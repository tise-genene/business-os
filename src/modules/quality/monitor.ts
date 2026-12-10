import {
  CheckRunStatus,
  ExpenseStatus,
  InboxItemStatus,
  JournalStatus,
  PaymentStatus,
  ReviewStatus,
  SourceVerificationStatus,
  WhtComplianceStatus,
} from "@prisma/client";
import Decimal from "decimal.js";
import { prisma } from "@/lib/db";
import { toDecimal } from "@/lib/money";
import { getOrganizationPolicyValue } from "@/modules/extensions/service";
import { getSpendableCashWaterfall } from "@/modules/finance/service";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";

export type DataQualityCheckCategory =
  | "DUPLICATE_TRANSACTIONS"
  | "UNBALANCED_JOURNALS"
  | "MISSING_REFERENCES"
  | "UNMATCHED_BANK_ITEMS"
  | "STALE_REGULATORY_KNOWLEDGE"
  | "SUSPICIOUS_INCONSISTENCIES";

export type DataQualitySeverity = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";

export interface DataQualityFinding {
  category: DataQualityCheckCategory;
  severity: DataQualitySeverity;
  title: string;
  detail: string;
  count: number;
  sampleIds: string[];
}

export interface DataQualityReport {
  organizationId: string;
  checkedAt: string;
  overallStatus: "HEALTHY" | "WARNING" | "CRITICAL";
  totalFindings: number;
  findings: DataQualityFinding[];
}

export async function runDataQualityMonitor(
  ctx: ActorContext,
  now = new Date(),
): Promise<DataQualityReport> {
  assertPermission(ctx, PERMISSIONS.FINANCE_READ);

  const [
    payments,
    expenses,
    journals,
    pendingInbox,
    verifiedSources,
    failedCheckRuns,
    pendingTaxRulesCount,
    waterfall,
    duplicateWindowHours,
    duplicateConfidenceThreshold,
  ] = await Promise.all([
    prisma.payment.findMany({
      where: {
        organizationId: ctx.organizationId,
        status: { not: PaymentStatus.REVERSED },
      },
      include: { customer: { select: { name: true } } },
      orderBy: { receivedAt: "desc" },
      take: 250,
    }),
    prisma.expense.findMany({
      where: {
        organizationId: ctx.organizationId,
        status: { in: [ExpenseStatus.PAID, ExpenseStatus.COMMITTED] },
      },
      orderBy: { expenseDate: "desc" },
      take: 250,
    }),
    prisma.journalEntry.findMany({
      where: {
        organizationId: ctx.organizationId,
        status: JournalStatus.POSTED,
      },
      include: { lines: true },
      orderBy: { entryDate: "desc" },
      take: 300,
    }),
    prisma.inboxTransaction.findMany({
      where: {
        organizationId: ctx.organizationId,
        status: InboxItemStatus.PENDING_REVIEW,
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
    prisma.regulatorySource.findMany({
      where: {
        isActive: true,
        verificationStatus: SourceVerificationStatus.VERIFIED,
      },
    }),
    prisma.sourceCheckRun.findMany({
      where: {
        status: CheckRunStatus.FAILED,
        startedAt: { gte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) },
      },
      orderBy: { startedAt: "desc" },
      take: 20,
    }),
    prisma.taxRule.count({
      where: { approvalStatus: ReviewStatus.PENDING },
    }),
    getSpendableCashWaterfall(ctx),
    getOrganizationPolicyValue<number>(
      ctx.organizationId,
      "finance.duplicate_window_hours",
      48,
    ),
    getOrganizationPolicyValue<number>(
      ctx.organizationId,
      "finance.duplicate_block_confidence",
      0.8,
    ),
  ]);

  const dupWindowMs = Math.max(1, Number(duplicateWindowHours)) * 60 * 60 * 1000;
  const findings: DataQualityFinding[] = [];

  // 1. Duplicate transaction detection (same vendor/customer + same ETB amount within configured window, or flagged inbox dup)
  const duplicateSampleIds: string[] = [];
  const expenseBuckets = new Map<string, Array<{ id: string; time: number }>>();
  for (const exp of expenses) {
    const key = `${exp.vendorName.trim().toLowerCase()}|${toDecimal(exp.amountEtb).toFixed(2)}`;
    const list = expenseBuckets.get(key) ?? [];
    const expTime = exp.expenseDate.getTime();
    if (list.some((prev) => Math.abs(prev.time - expTime) <= dupWindowMs)) {
      duplicateSampleIds.push(exp.id);
    }
    list.push({ id: exp.id, time: expTime });
    expenseBuckets.set(key, list);
  }
  const paymentBuckets = new Map<string, Array<{ id: string; time: number }>>();
  for (const pay of payments) {
    const key = `${pay.customerId}|${toDecimal(pay.amountEtb).toFixed(2)}`;
    const list = paymentBuckets.get(key) ?? [];
    const payTime = pay.receivedAt.getTime();
    if (list.some((prev) => Math.abs(prev.time - payTime) <= dupWindowMs)) {
      duplicateSampleIds.push(pay.id);
    }
    list.push({ id: pay.id, time: payTime });
    paymentBuckets.set(key, list);
  }
  for (const inboxItem of pendingInbox) {
    if (
      inboxItem.matchedEntityId &&
      Number(inboxItem.matchConfidence ?? 0) >= Number(duplicateConfidenceThreshold)
    ) {
      duplicateSampleIds.push(inboxItem.id);
    }
  }
  if (duplicateSampleIds.length > 0) {
    findings.push({
      category: "DUPLICATE_TRANSACTIONS",
      severity: "HIGH",
      title: "Potential duplicate transactions detected",
      detail: `${duplicateSampleIds.length} payment, expense, or pending bank item(s) match the same counterparty & amount within ${duplicateWindowHours} hours.`,
      count: duplicateSampleIds.length,
      sampleIds: duplicateSampleIds.slice(0, 10),
    });
  }

  // 2. Unbalanced journal detection
  const unbalancedIds: string[] = [];
  for (const je of journals) {
    const debits = je.lines.reduce(
      (sum, l) => sum.plus(toDecimal(l.debitEtb)),
      new Decimal(0),
    );
    const credits = je.lines.reduce(
      (sum, l) => sum.plus(toDecimal(l.creditEtb)),
      new Decimal(0),
    );
    if (je.lines.length < 2 || !debits.equals(credits)) {
      unbalancedIds.push(je.id);
    }
  }
  if (unbalancedIds.length > 0) {
    findings.push({
      category: "UNBALANCED_JOURNALS",
      severity: "CRITICAL",
      title: "Unbalanced or malformed journal entries detected",
      detail: `${unbalancedIds.length} posted journal entry(ies) fail double-entry balancing or minimum line count.`,
      count: unbalancedIds.length,
      sampleIds: unbalancedIds.slice(0, 10),
    });
  }

  // 3. Missing transaction references
  const missingRefIds: string[] = [];
  for (const pay of payments) {
    if (!pay.referenceNumber || pay.referenceNumber.trim().length === 0) {
      missingRefIds.push(pay.id);
    }
  }
  for (const exp of expenses) {
    if (
      exp.status === ExpenseStatus.PAID &&
      (!exp.receiptReference || exp.receiptReference.trim().length === 0)
    ) {
      missingRefIds.push(exp.id);
    }
  }
  if (missingRefIds.length > 0) {
    findings.push({
      category: "MISSING_REFERENCES",
      severity: "LOW",
      title: "Transactions missing bank or receipt reference",
      detail: `${missingRefIds.length} payment/paid expense record(s) have no receipt or bank transfer reference number (audit & Ethiopian tax deductibility risk).`,
      count: missingRefIds.length,
      sampleIds: missingRefIds.slice(0, 10),
    });
  }

  // 4. Unmatched bank transactions
  if (pendingInbox.length > 0) {
    findings.push({
      category: "UNMATCHED_BANK_ITEMS",
      severity: "MEDIUM",
      title: "Unmatched or pending bank transactions in inbox",
      detail: `${pendingInbox.length} imported bank/SMS transaction(s) remain unposted or awaiting classification/reconciliation.`,
      count: pendingInbox.length,
      sampleIds: pendingInbox.slice(0, 10).map((i) => i.id),
    });
  }

  // 5. Stale regulatory knowledge
  const staleSourceIds: string[] = [];
  for (const src of verifiedSources) {
    const maxAgeMs = Math.max(60, src.monitoringFrequencyMinutes * 2) * 60 * 1000;
    if (
      !src.lastSuccessfulCheckAt ||
      now.getTime() - src.lastSuccessfulCheckAt.getTime() > maxAgeMs
    ) {
      staleSourceIds.push(src.id);
    }
  }
  if (staleSourceIds.length > 0 || failedCheckRuns.length > 0 || pendingTaxRulesCount > 0) {
    const staleCount =
      staleSourceIds.length + failedCheckRuns.length + (pendingTaxRulesCount > 0 ? 1 : 0);
    findings.push({
      category: "STALE_REGULATORY_KNOWLEDGE",
      severity: failedCheckRuns.length > 0 ? "HIGH" : "MEDIUM",
      title: "Regulatory feed staleness or pending tax rule approvals",
      detail: `${staleSourceIds.length} verified source(s) overdue for check, ${failedCheckRuns.length} failed source fetch run(s) in last 7d, ${pendingTaxRulesCount} TaxRule(s) pending human approval.`,
      count: staleCount,
      sampleIds: [...staleSourceIds, ...failedCheckRuns.map((r) => r.id)].slice(0, 10),
    });
  }

  // 6. Suspicious financial inconsistencies
  const whtGapIds = expenses
    .filter(
      (e) =>
        e.whtComplianceStatus === WhtComplianceStatus.PAID_GROSS_WHT_GAP ||
        e.whtComplianceStatus === WhtComplianceStatus.MISSING_TIN_30_RISK,
    )
    .map((e) => e.id);

  const unrestrictedCash = toDecimal(waterfall.actualUnrestrictedCashEtb);
  const spendableCash = toDecimal(waterfall.trueSpendableCashEtb);

  if (unrestrictedCash.isNegative()) {
    findings.push({
      category: "SUSPICIOUS_INCONSISTENCIES",
      severity: "HIGH",
      title: "Negative unrestricted cash balance",
      detail: `Unrestricted Cash & Bank balance is ETB ${unrestrictedCash.toFixed(2)}, indicating missing incoming receipts/deposits or unrecorded opening capital.`,
      count: 1,
      sampleIds: [],
    });
  } else if (spendableCash.isNegative()) {
    findings.push({
      category: "SUSPICIOUS_INCONSISTENCIES",
      severity: "MEDIUM",
      title: "Spendable cash deficit against obligations",
      detail: `True Spendable Cash is ETB ${spendableCash.toFixed(2)} (cash-backed advances, taxes, payables, or committed bills exceed free cash).`,
      count: 1,
      sampleIds: [],
    });
  }

  if (whtGapIds.length > 0) {
    findings.push({
      category: "SUSPICIOUS_INCONSISTENCIES",
      severity: "HIGH",
      title: "Withholding tax compliance exposure",
      detail: `${whtGapIds.length} expense(s) are flagged PAID_GROSS_WHT_GAP or MISSING_TIN_30_RISK.`,
      count: whtGapIds.length,
      sampleIds: whtGapIds.slice(0, 10),
    });
  }

  const hasCritical = findings.some((f) => f.severity === "CRITICAL");
  const hasHigh = findings.some((f) => f.severity === "HIGH" || f.severity === "MEDIUM");

  return {
    organizationId: ctx.organizationId,
    checkedAt: now.toISOString(),
    overallStatus: hasCritical ? "CRITICAL" : hasHigh ? "WARNING" : "HEALTHY",
    totalFindings: findings.length,
    findings,
  };
}
