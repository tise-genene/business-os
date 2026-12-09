import {
  AccrualStatus,
  AccountType,
  InvoiceStatus,
  ReviewStatus,
} from "@prisma/client";
import Decimal from "decimal.js";
import { prisma } from "@/lib/db";
import { divMoney, subMoney, toDecimal } from "@/lib/money";
import {
  getExecutiveMetrics,
  listCustomerInvoices,
} from "@/modules/finance/service";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
  type Permission,
} from "@/modules/identity/permissions";

export interface CopilotCitation {
  type: "LEDGER" | "OPERATIONS" | "LEGAL_RULE" | "DOCUMENT";
  label: string;
  reference: string;
  effectiveDate?: string;
}

export interface CopilotToolCallTrace {
  tool: string;
  mode: "READ_ONLY" | "PROPOSE_MUTATION";
  status: "OK" | "DENIED";
}

export interface ToolDefinition {
  name: string;
  mode: "READ_ONLY" | "PROPOSE_MUTATION";
  requiredPermission: Permission;
  description: string;
}

export const COPILOT_TOOL_REGISTRY: ToolDefinition[] = [
  {
    name: "get_executive_summary",
    mode: "READ_ONLY",
    requiredPermission: PERMISSIONS.FINANCE_READ,
    description: "Read real cash, revenue, receivables, payables, and profit metrics.",
  },
  {
    name: "list_outstanding_receivables",
    mode: "READ_ONLY",
    requiredPermission: PERMISSIONS.FINANCE_READ,
    description: "List unpaid or partially paid customer invoices.",
  },
  {
    name: "list_accrued_payables",
    mode: "READ_ONLY",
    requiredPermission: PERMISSIONS.FINANCE_READ,
    description: "List accrued compensation and commissions owed to staff, contractors, or agents.",
  },
  {
    name: "search_approved_tax_law",
    mode: "READ_ONLY",
    requiredPermission: PERMISSIONS.REGULATORY_READ,
    description: "Search human-approved Ethiopian legal documents and effective-dated tax rules.",
  },
  {
    name: "evaluate_hiring_affordability",
    mode: "READ_ONLY",
    requiredPermission: PERMISSIONS.FINANCE_READ,
    description: "Simulate hiring affordability from real cash position and accrued payables.",
  },
  {
    name: "propose_payment_recording",
    mode: "PROPOSE_MUTATION",
    requiredPermission: PERMISSIONS.COPILOT_PROPOSE,
    description: "Create an approval-gated customer payment proposal without mutating ledger records.",
  },
  {
    name: "propose_expense_recording",
    mode: "PROPOSE_MUTATION",
    requiredPermission: PERMISSIONS.COPILOT_PROPOSE,
    description: "Create an approval-gated operating expense proposal without mutating ledger records.",
  },
];

export async function toolListExpenseAndCashAccounts(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.FINANCE_READ);
  const [expenseAccounts, cashAccounts] = await Promise.all([
    prisma.account.findMany({
      where: {
        organizationId: ctx.organizationId,
        type: AccountType.EXPENSE,
        isActive: true,
      },
      orderBy: { code: "asc" },
    }),
    prisma.cashAccount.findMany({
      where: { organizationId: ctx.organizationId, isActive: true },
      orderBy: { createdAt: "asc" },
    }),
  ]);
  return { expenseAccounts, cashAccounts };
}

export async function toolGetExecutiveSummary(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.FINANCE_READ);
  return getExecutiveMetrics(ctx);
}

export async function toolListOutstandingReceivables(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.FINANCE_READ);
  const invoices = await listCustomerInvoices(ctx);
  return invoices.filter(
    (inv) =>
      inv.status !== InvoiceStatus.PAID &&
      inv.status !== InvoiceStatus.VOID &&
      toDecimal(inv.outstandingEtb).gt(0),
  );
}

export async function toolListAccruedPayables(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.FINANCE_READ);
  const rows = await prisma.payeeAccrual.findMany({
    where: {
      organizationId: ctx.organizationId,
      status: { in: [AccrualStatus.ACCRUED, AccrualStatus.APPROVED] },
    },
    include: {
      payee: { select: { id: true, fullName: true, payeeType: true } },
    },
  });

  const byPayee = new Map<
    string,
    {
      payeeId: string;
      payeeName: string;
      payeeType: string;
      totalOwed: Decimal;
      itemsCount: number;
    }
  >();
  for (const r of rows) {
    const cur = byPayee.get(r.payeeId) ?? {
      payeeId: r.payeeId,
      payeeName: r.payee.fullName,
      payeeType: r.payee.payeeType,
      totalOwed: new Decimal(0),
      itemsCount: 0,
    };
    cur.totalOwed = cur.totalOwed.plus(toDecimal(r.payableEtb));
    cur.itemsCount += 1;
    byPayee.set(r.payeeId, cur);
  }

  return Array.from(byPayee.values()).map((p) => ({
    payeeId: p.payeeId,
    payeeName: p.payeeName,
    payeeType: p.payeeType,
    totalOwedEtb: p.totalOwed.toFixed(2),
    itemsCount: p.itemsCount,
  }));
}

export async function toolSearchApprovedTaxLaw(
  ctx: ActorContext,
  query: string,
) {
  assertPermission(ctx, PERMISSIONS.REGULATORY_READ);
  const terms = query
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 2)
    .slice(0, 6);

  const approvedRules = await prisma.taxRule.findMany({
    where: {
      approvalStatus: ReviewStatus.APPROVED,
      document: { reviewStatus: ReviewStatus.APPROVED },
    },
    include: {
      document: {
        select: {
          id: true,
          title: true,
          documentIdentifier: true,
          source: { select: { name: true } },
        },
      },
      provision: { select: { articleNumber: true, heading: true } },
    },
    orderBy: { effectiveFrom: "desc" },
    take: 15,
  });

  const approvedDocs = await prisma.regulatoryDocument.findMany({
    where: { reviewStatus: ReviewStatus.APPROVED },
    include: {
      source: { select: { name: true } },
      provisions: { take: 3 },
    },
    orderBy: { createdAt: "desc" },
    take: 15,
  });

  const matchedRules =
    terms.length === 0
      ? approvedRules
      : approvedRules.filter((r) => {
          const hay = `${r.name} ${r.taxCategory} ${r.ruleCode} ${r.document.title}`.toLowerCase();
          return terms.some((t) => hay.includes(t));
        });

  const matchedDocs =
    terms.length === 0
      ? approvedDocs
      : approvedDocs.filter((d) => {
          const hay = `${d.title} ${d.taxCategory} ${d.extractedText ?? ""}`.toLowerCase();
          return terms.some((t) => hay.includes(t));
        });

  return {
    matchedRules,
    matchedDocs,
    unverifiedNoticeCount: await prisma.ingestedAnnouncement.count({
      where: { reviewStatus: ReviewStatus.PENDING },
    }),
  };
}

export async function toolEvaluateHiringAffordability(
  ctx: ActorContext,
  monthlyGrossSalaryEtb: string | number,
) {
  assertPermission(ctx, PERMISSIONS.FINANCE_READ);
  const metrics = await getExecutiveMetrics(ctx);

  const cash = toDecimal(metrics.cashPositionEtb);
  const accruedPayables = toDecimal(metrics.accruedPayablesEtb);
  const freeCashAfterPayables = subMoney(cash, accruedPayables);
  const proposedSalary = toDecimal(monthlyGrossSalaryEtb);
  const currentNetProfit = toDecimal(metrics.netProfitEtb);

  const runwayMonthsWithNewHire =
    proposedSalary.gt(0) && freeCashAfterPayables.gt(0)
      ? divMoney(freeCashAfterPayables, proposedSalary).toFixed(1)
      : "0.0";

  return {
    cashPositionEtb: cash.toFixed(2),
    accruedPayablesEtb: accruedPayables.toFixed(2),
    netAvailableCashEtb: freeCashAfterPayables.toFixed(2),
    currentNetProfitEtb: currentNetProfit.toFixed(2),
    proposedMonthlySalaryEtb: proposedSalary.toFixed(2),
    estimatedSalaryCoverageMonths: runwayMonthsWithNewHire,
    canCoverFirstMonthFromNetCash: freeCashAfterPayables.gte(proposedSalary),
  };
}
