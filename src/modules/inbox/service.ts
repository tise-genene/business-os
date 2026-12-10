import {
  AccountType,
  CustomerType,
  InboxItemStatus,
  PaymentMethod,
  SupplierWhtStatus,
  TransactionClassification,
  WhtComplianceStatus,
  WhtSupplyType,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { toDecimal, toPrismaDecimal } from "@/lib/money";
import { getSystemAccount } from "@/modules/accounting/coa";
import { postJournalEntryInTx } from "@/modules/accounting/journal";
import {
  payPayeeAccrual,
  recordExpense,
  recordPayment,
} from "@/modules/finance/service";
import { recordAuditEvent } from "@/modules/identity/audit";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";
import { getOrganizationPolicyValue } from "@/modules/extensions/service";
import { findReconciliationCandidates } from "@/modules/reconciliation/service";
import { evaluateWhtEligibility } from "@/modules/tax/wht-engine";
import { parseEthiopianBankInput } from "./parser";

export const ingestInboxSchema = z.object({
  rawText: z
    .string()
    .trim()
    .min(5, "Paste an SMS, receipt text, or CSV statement")
    .max(50000),
});

export const postInboxItemSchema = z.object({
  inboxId: z.string().min(1),
  classification: z.nativeEnum(TransactionClassification).optional(),
  supplyType: z.nativeEnum(WhtSupplyType).default(WhtSupplyType.SERVICES),
  supplierStatus: z.nativeEnum(SupplierWhtStatus).default(SupplierWhtStatus.UNKNOWN),
  whtMode: z
    .enum([
      "AUTO_FROM_RULE",
      "NONE",
      "WITHHOLD_3_PCT",
      "WITHHOLD_30_PCT",
      "ALREADY_PAID_GROSS",
    ])
    .default("AUTO_FROM_RULE"),
  categoryAccountId: z.string().optional().nullable(),
  cashAccountId: z.string().min(1),
  targetCashAccountId: z.string().optional().nullable(),
  invoiceId: z.string().optional().nullable(),
  accrualId: z.string().optional().nullable(),
  counterpartyName: z.string().trim().min(2).max(160).optional(),
  supplierTin: z.string().trim().max(40).optional().nullable(),
  receiptReference: z.string().trim().max(120).optional().nullable(),
  allowDuplicateOverride: z.boolean().default(false),
});

export async function listInboxItems(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.FINANCE_READ);
  return prisma.inboxTransaction.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 50,
  });
}

export async function ingestToInbox(
  ctx: ActorContext,
  rawInput: z.input<typeof ingestInboxSchema>,
) {
  assertPermission(ctx, PERMISSIONS.FINANCE_WRITE);
  const parsed = ingestInboxSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid intake text", parsed.error.flatten());
  }

  const candidates = parseEthiopianBankInput(parsed.data.rawText);
  if (candidates.length === 0) {
    throw new ValidationError(
      "Could not detect any ETB amount or bank/Telebirr/CSV transaction rows in input.",
    );
  }

  let createdCount = 0;
  let duplicatesSkipped = 0;
  const createdItems = [];

  for (const c of candidates) {
    if (c.externalRef) {
      const existing = await prisma.inboxTransaction.findUnique({
        where: {
          organizationId_externalRef: {
            organizationId: ctx.organizationId,
            externalRef: c.externalRef,
          },
        },
      });
      if (existing) {
        duplicatesSkipped += 1;
        continue;
      }
    }

    const whtEval = await evaluateWhtEligibility({
      organizationId: ctx.organizationId,
      classification: c.classification,
      supplyType: c.supplyType,
      supplierStatus: SupplierWhtStatus.UNKNOWN,
      grossAmountEtb: c.amountEtb,
      transactionDate: c.occurredAt,
      requireApprovedRules: false,
    });

    const matches = await findReconciliationCandidates(ctx.organizationId, {
      direction: c.direction,
      counterpartyName: c.counterpartyName,
      amountEtb: c.amountEtb,
      occurredAt: c.occurredAt,
      externalRef: c.externalRef,
    });
    const topMatch = matches[0] ?? null;

    const noteParts = [whtEval.reason, ...whtEval.boundaryWarnings].filter(Boolean);

    const item = await prisma.inboxTransaction.create({
      data: {
        organizationId: ctx.organizationId,
        sourceChannel: c.sourceChannel,
        rawContent: c.rawContent,
        rawPayloadHash: c.rawPayloadHash,
        externalRef: c.externalRef,
        direction: c.direction,
        classification: c.classification,
        classificationConfidence: toPrismaDecimal(c.classificationConfidence),
        classificationReason: c.classificationReason,
        counterpartyName: c.counterpartyName,
        amountEtb: toPrismaDecimal(c.amountEtb),
        occurredAt: c.occurredAt,
        suggestedCategoryRole: c.suggestedCategoryRole,
        whtFlag: whtEval.eligible
          ? "WHT_ELIGIBLE"
          : whtEval.requiresProfessionalReview
            ? "PROFESSIONAL_REVIEW"
            : "NOT_APPLICABLE",
        whtRuleId: whtEval.ruleId,
        suggestedWht3Etb: toPrismaDecimal(whtEval.whtAmountEtb),
        suggestedWht30Etb: toPrismaDecimal(whtEval.alternativeNoTinWhtEtb ?? "0"),
        whtComplianceNote: noteParts.join(" "),
        matchedEntityType: topMatch?.entityType ?? null,
        matchedEntityId: topMatch?.entityId ?? null,
        matchConfidence: topMatch ? toPrismaDecimal(topMatch.confidence) : null,
        matchReasons: topMatch?.reasons ?? [],
        createdByUserId: ctx.userId,
      },
    });

    createdItems.push(item);
    createdCount += 1;
  }

  await recordAuditEvent(prisma, {
    organizationId: ctx.organizationId,
    actorUserId: ctx.userId,
    action: "inbox.transactions_parsed",
    entityType: "InboxTransaction",
    entityId: createdItems[0]?.id ?? "BATCH",
    metadata: {
      parsedCount: candidates.length,
      createdCount,
      duplicatesSkipped,
    },
  });

  return { createdCount, duplicatesSkipped, items: createdItems };
}

export async function postInboxItem(
  ctx: ActorContext,
  rawInput: z.input<typeof postInboxItemSchema>,
) {
  assertPermission(ctx, PERMISSIONS.FINANCE_WRITE);
  const parsed = postInboxItemSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid inbox posting parameters", parsed.error.flatten());
  }

  const item = await prisma.inboxTransaction.findFirst({
    where: { id: parsed.data.inboxId, organizationId: ctx.organizationId },
  });
  if (!item) throw new NotFoundError("Inbox item not found in organization");
  if (item.status !== InboxItemStatus.PENDING_REVIEW) {
    throw new ConflictError(`Inbox item is already ${item.status}`);
  }

  const finalClassification = parsed.data.classification ?? item.classification;
  if (finalClassification === TransactionClassification.UNCERTAIN) {
    throw new ValidationError(
      "Transaction classification is UNCERTAIN. Choose an explicit classification before posting to the General Ledger.",
    );
  }

  const dupBlockConfidence = await getOrganizationPolicyValue<number>(
    ctx.organizationId,
    "finance.duplicate_block_confidence",
    0.8,
  );

  if (
    !parsed.data.allowDuplicateOverride &&
    (item.matchedEntityType === "PAYMENT" || item.matchedEntityType === "EXPENSE") &&
    item.matchConfidence &&
    toDecimal(item.matchConfidence).gte(dupBlockConfidence)
  ) {
    throw new ConflictError(
      `High-confidence duplicate match detected (${item.matchedEntityType} ${item.matchedEntityId}). Use Reconcile instead of creating a duplicate entry.`,
    );
  }

  const partyName = parsed.data.counterpartyName ?? item.counterpartyName;
  const amount = toDecimal(item.amountEtb);
  const cashAccount = await prisma.cashAccount.findFirst({
    where: { id: parsed.data.cashAccountId, organizationId: ctx.organizationId },
  });
  if (!cashAccount) throw new NotFoundError("Cash account not found in organization");
  const cashGlId =
    cashAccount.glAccountId ??
    (await getSystemAccount(prisma, ctx.organizationId, "BANK_DEFAULT")).id;

  let journalEntryId: string;

  switch (finalClassification) {
    case TransactionClassification.CUSTOMER_RECEIPT: {
      let customer = await prisma.customer.findFirst({
        where: {
          organizationId: ctx.organizationId,
          name: { equals: partyName, mode: "insensitive" },
        },
      });
      if (!customer) {
        customer = await prisma.customer.create({
          data: {
            organizationId: ctx.organizationId,
            name: partyName,
            customerType: CustomerType.BUSINESS,
            phone: "Not provided",
          },
        });
      }

      const method =
        item.sourceChannel === "TELEBIRR_SMS"
          ? PaymentMethod.TELEBIRR
          : PaymentMethod.BANK_TRANSFER;

      const invoiceId =
        parsed.data.invoiceId ??
        (item.matchedEntityType === "CUSTOMER_INVOICE" ? item.matchedEntityId : null);

      const res = await recordPayment(ctx, {
        idempotencyKey: item.externalRef ?? `inbox-pay-${item.id}`,
        cashAccountId: cashAccount.id,
        customerId: customer.id,
        invoiceId,
        amountEtb: amount.toFixed(4),
        receivedAt: item.occurredAt,
        paymentMethod: method,
        referenceNumber: item.externalRef,
        notes: item.rawContent.slice(0, 280),
      });
      journalEntryId = res.journalEntry.id;
      break;
    }

    case TransactionClassification.SUPPLIER_PAYMENT:
    case TransactionClassification.BANK_CHARGE:
    case TransactionClassification.PAYROLL: {
      const effectiveSupplyType =
        finalClassification === TransactionClassification.SUPPLIER_PAYMENT
          ? parsed.data.supplyType
          : WhtSupplyType.EXEMPT_NON_WHT;

      let categoryAccountId = parsed.data.categoryAccountId ?? null;
      if (!categoryAccountId) {
        const targetRole =
          finalClassification === TransactionClassification.BANK_CHARGE
            ? "BANK_CHARGES_EXPENSE"
            : finalClassification === TransactionClassification.PAYROLL
              ? "ADMIN_EXPENSE"
              : item.suggestedCategoryRole;
        const acc =
          (await prisma.account.findFirst({
            where: {
              organizationId: ctx.organizationId,
              systemRole: targetRole,
              type: AccountType.EXPENSE,
            },
          })) ??
          (await prisma.account.findFirst({
            where: {
              organizationId: ctx.organizationId,
              type: AccountType.EXPENSE,
              isActive: true,
            },
          }));
        if (!acc) throw new NotFoundError("No expense GL account found");
        categoryAccountId = acc.id;
      }

      const effectiveSupplierStatus =
        parsed.data.whtMode === "WITHHOLD_30_PCT"
          ? SupplierWhtStatus.NO_TIN_OR_LICENSE
          : parsed.data.whtMode === "WITHHOLD_3_PCT"
            ? SupplierWhtStatus.TIN_AND_LICENSE
            : parsed.data.supplierStatus;

      const whtEval = await evaluateWhtEligibility({
        organizationId: ctx.organizationId,
        classification: finalClassification,
        supplyType: effectiveSupplyType,
        supplierStatus: effectiveSupplierStatus,
        grossAmountEtb: amount,
        transactionDate: item.occurredAt,
        requireApprovedRules: false,
      });

      let whtRate = "0";
      let whtWithheld = "0";
      let complianceStatus: WhtComplianceStatus = WhtComplianceStatus.NOT_APPLICABLE;

      if (
        finalClassification === TransactionClassification.SUPPLIER_PAYMENT &&
        effectiveSupplyType !== WhtSupplyType.EXEMPT_NON_WHT
      ) {
        if (parsed.data.whtMode === "NONE") {
          complianceStatus =
            effectiveSupplierStatus === SupplierWhtStatus.EXEMPT_MICRO_OR_GOV
              ? WhtComplianceStatus.EXEMPT_SUPPLIER_OR_NON_AGENT
              : WhtComplianceStatus.NOT_APPLICABLE;
        } else if (parsed.data.whtMode === "ALREADY_PAID_GROSS") {
          complianceStatus = whtEval.eligible
            ? WhtComplianceStatus.PAID_GROSS_WHT_GAP
            : WhtComplianceStatus.NOT_APPLICABLE;
        } else if (
          parsed.data.whtMode === "WITHHOLD_30_PCT" ||
          (parsed.data.whtMode === "AUTO_FROM_RULE" &&
            effectiveSupplierStatus === SupplierWhtStatus.NO_TIN_OR_LICENSE &&
            whtEval.eligible)
        ) {
          whtRate = whtEval.ratePercent;
          whtWithheld = whtEval.whtAmountEtb;
          complianceStatus =
            toDecimal(whtWithheld).gt(0)
              ? WhtComplianceStatus.MISSING_TIN_30_RISK
              : WhtComplianceStatus.NOT_APPLICABLE;
        } else if (
          parsed.data.whtMode === "WITHHOLD_3_PCT" ||
          (parsed.data.whtMode === "AUTO_FROM_RULE" && whtEval.eligible)
        ) {
          whtRate = whtEval.ratePercent;
          whtWithheld = whtEval.whtAmountEtb;
          complianceStatus =
            toDecimal(whtWithheld).gt(0)
              ? WhtComplianceStatus.WITHHELD_COMPLIANT
              : WhtComplianceStatus.NOT_APPLICABLE;
        }
      }

      const res = await recordExpense(ctx, {
        idempotencyKey: item.externalRef ?? `inbox-exp-${item.id}`,
        vendorName: partyName,
        supplierTin: parsed.data.supplierTin ?? null,
        supplierStatus: effectiveSupplierStatus,
        supplyType: effectiveSupplyType,
        receiptReference: parsed.data.receiptReference ?? item.externalRef ?? null,
        categoryAccountId,
        cashAccountId: cashAccount.id,
        expenseDate: item.occurredAt,
        description: item.rawContent.slice(0, 280),
        amountEtb: amount.toFixed(4),
        whtRuleId: whtEval.ruleId,
        whtRatePercent: whtRate,
        whtWithheldEtb: whtWithheld,
        whtComplianceStatus: complianceStatus,
      });
      if (!res.journalEntry) throw new Error("Expected posted journal entry for paid expense");
      journalEntryId = res.journalEntry.id;
      break;
    }

    case TransactionClassification.TUTOR_OR_CONTRACTOR_PAYOUT: {
      const accrualId =
        parsed.data.accrualId ??
        (item.matchedEntityType === "PAYEE_ACCRUAL" ? item.matchedEntityId : null);

      if (accrualId) {
        const whtEval = await evaluateWhtEligibility({
          organizationId: ctx.organizationId,
          classification: finalClassification,
          supplyType: WhtSupplyType.SERVICES,
          supplierStatus: parsed.data.supplierStatus,
          grossAmountEtb: amount,
          transactionDate: item.occurredAt,
          requireApprovedRules: false,
        });
        const res = await payPayeeAccrual(ctx, {
          accrualId,
          cashAccountId: cashAccount.id,
          whtWithheldEtb: whtEval.eligible ? whtEval.whtAmountEtb : "0",
          paidAt: item.occurredAt,
        });
        journalEntryId = res.journalEntry.id;
      } else {
        const costAcc = await getSystemAccount(
          prisma,
          ctx.organizationId,
          "DIRECT_DELIVERY_COST",
        );
        const whtEval = await evaluateWhtEligibility({
          organizationId: ctx.organizationId,
          classification: finalClassification,
          supplyType: WhtSupplyType.SERVICES,
          supplierStatus: parsed.data.supplierStatus,
          grossAmountEtb: amount,
          transactionDate: item.occurredAt,
          requireApprovedRules: false,
        });
        const whtWithheld =
          parsed.data.whtMode === "NONE" || parsed.data.whtMode === "ALREADY_PAID_GROSS"
            ? "0"
            : whtEval.whtAmountEtb;
        const res = await recordExpense(ctx, {
          idempotencyKey: item.externalRef ?? `inbox-payout-${item.id}`,
          vendorName: partyName,
          supplierTin: parsed.data.supplierTin ?? null,
          supplierStatus: parsed.data.supplierStatus,
          supplyType: WhtSupplyType.SERVICES,
          receiptReference: parsed.data.receiptReference ?? item.externalRef ?? null,
          categoryAccountId: costAcc.id,
          cashAccountId: cashAccount.id,
          expenseDate: item.occurredAt,
          description: item.rawContent.slice(0, 280),
          amountEtb: amount.toFixed(4),
          whtRuleId: whtEval.ruleId,
          whtRatePercent: whtEval.ratePercent,
          whtWithheldEtb: whtWithheld,
          whtComplianceStatus:
            toDecimal(whtWithheld).gt(0)
              ? WhtComplianceStatus.WITHHELD_COMPLIANT
              : WhtComplianceStatus.NOT_APPLICABLE,
        });
        if (!res.journalEntry) throw new Error("Expected posted journal entry for paid payout");
        journalEntryId = res.journalEntry.id;
      }
      break;
    }

    case TransactionClassification.INTERNAL_TRANSFER: {
      if (!parsed.data.targetCashAccountId) {
        throw new ValidationError(
          "Internal transfer requires selecting a target cash/bank account.",
        );
      }
      if (parsed.data.targetCashAccountId === cashAccount.id) {
        throw new ValidationError("Source and target cash accounts must be different.");
      }
      const targetCash = await prisma.cashAccount.findFirst({
        where: {
          id: parsed.data.targetCashAccountId,
          organizationId: ctx.organizationId,
        },
      });
      if (!targetCash) throw new NotFoundError("Target cash account not found");
      const targetGlId =
        targetCash.glAccountId ??
        (await getSystemAccount(prisma, ctx.organizationId, "BANK_DEFAULT")).id;

      const je = await prisma.$transaction((tx) =>
        postJournalEntryInTx(tx, ctx, {
          entryDate: item.occurredAt,
          description: `Internal transfer: ${cashAccount.name} -> ${targetCash.name}`,
          sourceType: "INTERNAL_TRANSFER",
          sourceId: item.id,
          lines: [
            {
              accountId: targetGlId,
              debitEtb: amount.toFixed(4),
              creditEtb: "0",
              description: `Transfer in to ${targetCash.name}`,
            },
            {
              accountId: cashGlId,
              debitEtb: "0",
              creditEtb: amount.toFixed(4),
              description: `Transfer out from ${cashAccount.name}`,
            },
          ],
        }),
      );
      journalEntryId = je.id;
      break;
    }

    case TransactionClassification.LOAN_PROCEEDS:
    case TransactionClassification.LOAN_REPAYMENT: {
      const loanAcc = await getSystemAccount(
        prisma,
        ctx.organizationId,
        "LOANS_PAYABLE",
      );
      const isProceeds = finalClassification === TransactionClassification.LOAN_PROCEEDS;
      const je = await prisma.$transaction((tx) =>
        postJournalEntryInTx(tx, ctx, {
          entryDate: item.occurredAt,
          description: `${isProceeds ? "Loan proceeds received" : "Loan principal repayment"} — ${partyName}`,
          sourceType: finalClassification,
          sourceId: item.id,
          lines: isProceeds
            ? [
                { accountId: cashGlId, debitEtb: amount.toFixed(4), creditEtb: "0" },
                { accountId: loanAcc.id, debitEtb: "0", creditEtb: amount.toFixed(4) },
              ]
            : [
                { accountId: loanAcc.id, debitEtb: amount.toFixed(4), creditEtb: "0" },
                { accountId: cashGlId, debitEtb: "0", creditEtb: amount.toFixed(4) },
              ],
        }),
      );
      journalEntryId = je.id;
      break;
    }

    case TransactionClassification.OWNER_CONTRIBUTION: {
      const capAcc = await getSystemAccount(
        prisma,
        ctx.organizationId,
        "EQUITY_CAPITAL",
      );
      const je = await prisma.$transaction((tx) =>
        postJournalEntryInTx(tx, ctx, {
          entryDate: item.occurredAt,
          description: `Owner capital contribution — ${partyName}`,
          sourceType: "OWNER_CONTRIBUTION",
          sourceId: item.id,
          lines: [
            { accountId: cashGlId, debitEtb: amount.toFixed(4), creditEtb: "0" },
            { accountId: capAcc.id, debitEtb: "0", creditEtb: amount.toFixed(4) },
          ],
        }),
      );
      journalEntryId = je.id;
      break;
    }

    case TransactionClassification.OWNER_WITHDRAWAL: {
      const drawAcc = await getSystemAccount(
        prisma,
        ctx.organizationId,
        "OWNER_DRAWINGS",
      );
      const je = await prisma.$transaction((tx) =>
        postJournalEntryInTx(tx, ctx, {
          entryDate: item.occurredAt,
          description: `Owner withdrawal / drawings — ${partyName}`,
          sourceType: "OWNER_WITHDRAWAL",
          sourceId: item.id,
          lines: [
            { accountId: drawAcc.id, debitEtb: amount.toFixed(4), creditEtb: "0" },
            { accountId: cashGlId, debitEtb: "0", creditEtb: amount.toFixed(4) },
          ],
        }),
      );
      journalEntryId = je.id;
      break;
    }

    case TransactionClassification.CUSTOMER_REFUND: {
      const unearnedAcc = await getSystemAccount(
        prisma,
        ctx.organizationId,
        "UNEARNED_REVENUE",
      );
      const je = await prisma.$transaction((tx) =>
        postJournalEntryInTx(tx, ctx, {
          entryDate: item.occurredAt,
          description: `Customer refund — ${partyName}`,
          sourceType: "CUSTOMER_REFUND",
          sourceId: item.id,
          lines: [
            { accountId: unearnedAcc.id, debitEtb: amount.toFixed(4), creditEtb: "0" },
            { accountId: cashGlId, debitEtb: "0", creditEtb: amount.toFixed(4) },
          ],
        }),
      );
      journalEntryId = je.id;
      break;
    }

    case TransactionClassification.SUPPLIER_REFUND: {
      const opExpAcc = await getSystemAccount(
        prisma,
        ctx.organizationId,
        "OPERATING_EXPENSE",
      );
      const je = await prisma.$transaction((tx) =>
        postJournalEntryInTx(tx, ctx, {
          entryDate: item.occurredAt,
          description: `Supplier refund received — ${partyName}`,
          sourceType: "SUPPLIER_REFUND",
          sourceId: item.id,
          lines: [
            { accountId: cashGlId, debitEtb: amount.toFixed(4), creditEtb: "0" },
            { accountId: opExpAcc.id, debitEtb: "0", creditEtb: amount.toFixed(4) },
          ],
        }),
      );
      journalEntryId = je.id;
      break;
    }
  }

  const updated = await prisma.inboxTransaction.update({
    where: { id: item.id },
    data: {
      classification: finalClassification,
      status: InboxItemStatus.POSTED,
      postedJournalEntryId: journalEntryId,
    },
  });

  await recordAuditEvent(prisma, {
    organizationId: ctx.organizationId,
    actorUserId: ctx.userId,
    action: "inbox.transaction_posted",
    entityType: "InboxTransaction",
    entityId: item.id,
    metadata: {
      classification: finalClassification,
      amountEtb: amount.toFixed(2),
      journalEntryId,
    },
  });

  return updated;
}

export async function ignoreInboxItem(ctx: ActorContext, inboxId: string) {
  assertPermission(ctx, PERMISSIONS.FINANCE_WRITE);
  const item = await prisma.inboxTransaction.findFirst({
    where: { id: inboxId, organizationId: ctx.organizationId },
  });
  if (!item) throw new NotFoundError("Inbox item not found");

  return prisma.inboxTransaction.update({
    where: { id: item.id },
    data: { status: InboxItemStatus.IGNORED },
  });
}
