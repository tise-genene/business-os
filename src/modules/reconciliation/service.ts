import {
  AccrualStatus,
  InboxDirection,
  InboxItemStatus,
  InvoiceStatus,
  PaymentStatus,
} from "@prisma/client";
import Decimal from "decimal.js";
import { prisma } from "@/lib/db";
import { ConflictError, NotFoundError } from "@/lib/errors";
import { subMoney, toDecimal } from "@/lib/money";
import { recordAuditEvent } from "@/modules/identity/audit";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";

export interface ReconciliationCandidate {
  entityType: "PAYMENT" | "EXPENSE" | "CUSTOMER_INVOICE" | "PAYEE_ACCRUAL";
  entityId: string;
  label: string;
  amountEtb: string;
  confidence: number;
  reasons: string[];
  isDuplicateWarning: boolean;
}

function daysBetween(a: Date, b: Date): number {
  return Math.abs(a.getTime() - b.getTime()) / (1000 * 60 * 60 * 24);
}

function nameOverlap(a: string, b: string): boolean {
  const norm = (s: string) =>
    s
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 3);
  const wordsA = norm(a);
  const wordsB = norm(b);
  return wordsA.some((w) => wordsB.includes(w));
}

export async function findReconciliationCandidates(
  organizationId: string,
  input: {
    direction: InboxDirection;
    counterpartyName: string;
    amountEtb: Decimal.Value;
    occurredAt: Date;
    externalRef: string | null;
  },
): Promise<ReconciliationCandidate[]> {
  const targetAmt = toDecimal(input.amountEtb);
  const candidates: ReconciliationCandidate[] = [];
  const extRef = input.externalRef?.trim().toUpperCase() ?? null;

  if (input.direction === InboxDirection.INFLOW) {
    const [payments, invoices] = await Promise.all([
      prisma.payment.findMany({
        where: {
          organizationId,
          status: { not: PaymentStatus.REVERSED },
        },
        include: { customer: { select: { name: true } } },
        orderBy: { receivedAt: "desc" },
        take: 100,
      }),
      prisma.customerInvoice.findMany({
        where: {
          organizationId,
          status: { in: [InvoiceStatus.ISSUED, InvoiceStatus.PARTIALLY_PAID] },
        },
        include: {
          customer: { select: { name: true } },
          allocations: true,
        },
        orderBy: { dueDate: "asc" },
        take: 100,
      }),
    ]);

    for (const p of payments) {
      let score = 0;
      const reasons: string[] = [];

      if (
        extRef &&
        (p.referenceNumber?.toUpperCase() === extRef ||
          p.idempotencyKey.toUpperCase() === extRef)
      ) {
        score += 0.55;
        reasons.push(`Exact bank/mobile reference match (${extRef})`);
      }
      if (toDecimal(p.amountEtb).minus(targetAmt).abs().lte(new Decimal("0.01"))) {
        score += 0.3;
        reasons.push(`Exact amount match (ETB ${targetAmt.toFixed(2)})`);
      }
      const d = daysBetween(p.receivedAt, input.occurredAt);
      if (d <= 3) {
        score += 0.1;
        reasons.push(`Date within ${Math.round(d)} day(s)`);
      }
      if (nameOverlap(p.customer.name, input.counterpartyName)) {
        score += 0.15;
        reasons.push(`Counterparty matches '${p.customer.name}'`);
      }

      if (score >= 0.4) {
        candidates.push({
          entityType: "PAYMENT",
          entityId: p.id,
          label: `Existing Payment from ${p.customer.name} (${p.referenceNumber ?? p.idempotencyKey})`,
          amountEtb: toDecimal(p.amountEtb).toFixed(2),
          confidence: Math.min(0.99, Number(score.toFixed(2))),
          reasons,
          isDuplicateWarning: true,
        });
      }
    }

    for (const inv of invoices) {
      const paid = inv.allocations.reduce(
        (acc, al) => acc.plus(toDecimal(al.amountEtb)),
        new Decimal(0),
      );
      const outstanding = subMoney(inv.totalEtb, paid);
      if (outstanding.lte(0)) continue;

      let score = 0;
      const reasons: string[] = [];
      if (outstanding.minus(targetAmt).abs().lte(new Decimal("0.01"))) {
        score += 0.55;
        reasons.push(`Matches open invoice balance (ETB ${outstanding.toFixed(2)})`);
      } else if (targetAmt.lt(outstanding)) {
        score += 0.25;
        reasons.push(`Partial settlement candidate for invoice ${inv.invoiceNumber}`);
      }
      if (nameOverlap(inv.customer.name, input.counterpartyName)) {
        score += 0.35;
        reasons.push(`Customer matches '${inv.customer.name}'`);
      }
      if (score >= 0.5) {
        candidates.push({
          entityType: "CUSTOMER_INVOICE",
          entityId: inv.id,
          label: `Open Invoice ${inv.invoiceNumber} — ${inv.customer.name} (Due ETB ${outstanding.toFixed(2)})`,
          amountEtb: outstanding.toFixed(2),
          confidence: Math.min(0.99, Number(score.toFixed(2))),
          reasons,
          isDuplicateWarning: false,
        });
      }
    }
  } else {
    const [expenses, accruals] = await Promise.all([
      prisma.expense.findMany({
        where: { organizationId, status: { not: "VOID" } },
        orderBy: { expenseDate: "desc" },
        take: 100,
      }),
      prisma.payeeAccrual.findMany({
        where: {
          organizationId,
          status: { in: [AccrualStatus.ACCRUED, AccrualStatus.APPROVED] },
        },
        include: { payee: { select: { fullName: true } } },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
    ]);

    for (const ex of expenses) {
      let score = 0;
      const reasons: string[] = [];
      if (
        extRef &&
        (ex.receiptReference?.toUpperCase() === extRef ||
          ex.idempotencyKey?.toUpperCase() === extRef)
      ) {
        score += 0.55;
        reasons.push(`Exact receipt/bank reference match (${extRef})`);
      }
      const matchesGross = toDecimal(ex.amountEtb)
        .minus(targetAmt)
        .abs()
        .lte(new Decimal("0.01"));
      const matchesNet = toDecimal(ex.netPaidEtb)
        .minus(targetAmt)
        .abs()
        .lte(new Decimal("0.01"));
      if (matchesGross || matchesNet) {
        score += 0.3;
        reasons.push(
          matchesNet && !matchesGross
            ? `Matches net paid after WHT (ETB ${toDecimal(ex.netPaidEtb).toFixed(2)})`
            : `Exact amount match (ETB ${targetAmt.toFixed(2)})`,
        );
      }
      const d = daysBetween(ex.expenseDate, input.occurredAt);
      if (d <= 3) {
        score += 0.1;
        reasons.push(`Date within ${Math.round(d)} day(s)`);
      }
      if (nameOverlap(ex.vendorName, input.counterpartyName)) {
        score += 0.15;
        reasons.push(`Vendor matches '${ex.vendorName}'`);
      }

      if (score >= 0.4) {
        candidates.push({
          entityType: "EXPENSE",
          entityId: ex.id,
          label: `Existing Expense to ${ex.vendorName} (${ex.receiptReference ?? ex.expenseDate.toISOString().slice(0, 10)})`,
          amountEtb: toDecimal(ex.amountEtb).toFixed(2),
          confidence: Math.min(0.99, Number(score.toFixed(2))),
          reasons,
          isDuplicateWarning: true,
        });
      }
    }

    for (const ac of accruals) {
      let score = 0;
      const reasons: string[] = [];
      if (toDecimal(ac.payableEtb).minus(targetAmt).abs().lte(new Decimal("0.01"))) {
        score += 0.55;
        reasons.push(`Exact payable match (ETB ${toDecimal(ac.payableEtb).toFixed(2)})`);
      }
      if (nameOverlap(ac.payee.fullName, input.counterpartyName)) {
        score += 0.35;
        reasons.push(`Payee matches '${ac.payee.fullName}'`);
      }
      if (score >= 0.5) {
        candidates.push({
          entityType: "PAYEE_ACCRUAL",
          entityId: ac.id,
          label: `Unpaid Payable to ${ac.payee.fullName} — ${ac.description}`,
          amountEtb: toDecimal(ac.payableEtb).toFixed(2),
          confidence: Math.min(0.99, Number(score.toFixed(2))),
          reasons,
          isDuplicateWarning: false,
        });
      }
    }
  }

  return candidates.sort((a, b) => b.confidence - a.confidence);
}

/**
 * Reconciles an imported InboxTransaction against an already-recorded Payment or Expense
 * WITHOUT creating a duplicate JournalEntry, preserving the original imported artifact.
 */
export async function reconcileInboxWithExistingRecord(
  ctx: ActorContext,
  input: {
    inboxId: string;
    matchedEntityType: "PAYMENT" | "EXPENSE";
    matchedEntityId: string;
  },
) {
  assertPermission(ctx, PERMISSIONS.FINANCE_WRITE);

  const item = await prisma.inboxTransaction.findFirst({
    where: { id: input.inboxId, organizationId: ctx.organizationId },
  });
  if (!item) throw new NotFoundError("Inbox item not found");
  if (item.status !== InboxItemStatus.PENDING_REVIEW) {
    throw new ConflictError(`Inbox item is already ${item.status}`);
  }

  let linkedJournalId: string | null = null;
  if (input.matchedEntityType === "PAYMENT") {
    const p = await prisma.payment.findFirst({
      where: { id: input.matchedEntityId, organizationId: ctx.organizationId },
    });
    if (!p) throw new NotFoundError("Matched payment not found in organization");
    linkedJournalId = p.journalEntryId;
  } else {
    const ex = await prisma.expense.findFirst({
      where: { id: input.matchedEntityId, organizationId: ctx.organizationId },
    });
    if (!ex) throw new NotFoundError("Matched expense not found in organization");
    linkedJournalId = ex.journalEntryId;
  }

  const updated = await prisma.inboxTransaction.update({
    where: { id: item.id },
    data: {
      status: InboxItemStatus.RECONCILED,
      matchedEntityType: input.matchedEntityType,
      matchedEntityId: input.matchedEntityId,
      postedJournalEntryId: linkedJournalId,
    },
  });

  await recordAuditEvent(prisma, {
    organizationId: ctx.organizationId,
    actorUserId: ctx.userId,
    action: "reconciliation.matched_existing_record",
    entityType: "InboxTransaction",
    entityId: item.id,
    metadata: {
      matchedEntityType: input.matchedEntityType,
      matchedEntityId: input.matchedEntityId,
      linkedJournalId,
    },
  });

  return updated;
}
