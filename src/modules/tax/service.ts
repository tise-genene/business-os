import {
  ReviewStatus,
  TaxCalculationMethod,
  TaxPeriodStatus,
  TaxpayerCategory,
} from "@prisma/client";
import Decimal from "decimal.js";
import { z } from "zod";
import { formatDualDate } from "@/lib/calendar/ethiopian";
import { prisma } from "@/lib/db";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { divMoney, mulMoney, roundEtb, toDecimal, toPrismaDecimal } from "@/lib/money";
import { recordAuditEvent } from "@/modules/identity/audit";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";

export const createTaxRuleSchema = z.object({
  documentId: z.string().min(1),
  provisionId: z.string().optional().nullable(),
  ruleCode: z.string().trim().min(2).max(80),
  name: z.string().trim().min(3).max(160),
  taxCategory: z.string().trim().min(2).max(80),
  taxpayerCategory: z.nativeEnum(TaxpayerCategory),
  calculationMethod: z.nativeEnum(TaxCalculationMethod),
  ratePercent: z.union([z.string(), z.number()]).optional().nullable(),
  thresholdEtb: z.union([z.string(), z.number()]).optional().nullable(),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export const approveTaxRuleSchema = z.object({
  taxRuleId: z.string().min(1),
  decision: z.enum(["APPROVED", "REJECTED"]),
  notes: z.string().trim().min(3).max(1000),
});

export const createTaxPeriodSchema = z.object({
  taxCategory: z.string().trim().min(2).max(80),
  periodLabel: z.string().trim().min(2).max(100),
  startDate: z.coerce.date(),
  endDate: z.coerce.date(),
  filingDueDate: z.coerce.date(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export async function listTaxRules(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.REGULATORY_READ);
  return prisma.taxRule.findMany({
    include: {
      document: {
        select: {
          id: true,
          title: true,
          documentIdentifier: true,
          reviewStatus: true,
          source: { select: { name: true } },
        },
      },
      provision: { select: { id: true, articleNumber: true, heading: true } },
      approvedBy: { select: { id: true, fullName: true } },
    },
    orderBy: [{ taxCategory: "asc" }, { effectiveFrom: "desc" }],
  });
}

export async function createTaxRuleProposal(
  ctx: ActorContext,
  rawInput: z.input<typeof createTaxRuleSchema>,
) {
  assertPermission(ctx, PERMISSIONS.REGULATORY_REVIEW);
  const parsed = createTaxRuleSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid tax rule input", parsed.error.flatten());
  }

  return prisma.$transaction(async (tx) => {
    const doc = await tx.regulatoryDocument.findUnique({
      where: { id: parsed.data.documentId },
    });
    if (!doc) throw new NotFoundError("Source legal document not found");

    const rule = await tx.taxRule.create({
      data: {
        documentId: doc.id,
        provisionId: parsed.data.provisionId ?? null,
        ruleCode: parsed.data.ruleCode,
        name: parsed.data.name,
        taxCategory: parsed.data.taxCategory.toUpperCase(),
        taxpayerCategory: parsed.data.taxpayerCategory,
        calculationMethod: parsed.data.calculationMethod,
        ratePercent:
          parsed.data.ratePercent != null
            ? toPrismaDecimal(parsed.data.ratePercent)
            : null,
        thresholdEtb:
          parsed.data.thresholdEtb != null
            ? toPrismaDecimal(parsed.data.thresholdEtb)
            : null,
        effectiveFrom: parsed.data.effectiveFrom,
        effectiveTo: parsed.data.effectiveTo ?? null,
        approvalStatus: ReviewStatus.PENDING,
        notes: parsed.data.notes ?? null,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "tax.rule_proposed",
      entityType: "TaxRule",
      entityId: rule.id,
      metadata: {
        ruleCode: rule.ruleCode,
        taxCategory: rule.taxCategory,
        effectiveFrom: rule.effectiveFrom.toISOString().slice(0, 10),
      },
    });

    return rule;
  });
}

export async function approveOrRejectTaxRule(
  ctx: ActorContext,
  rawInput: z.input<typeof approveTaxRuleSchema>,
) {
  assertPermission(ctx, PERMISSIONS.REGULATORY_APPROVE);
  const parsed = approveTaxRuleSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid tax rule review", parsed.error.flatten());
  }

  return prisma.$transaction(async (tx) => {
    const rule = await tx.taxRule.findUnique({
      where: { id: parsed.data.taxRuleId },
      include: { document: true },
    });
    if (!rule) throw new NotFoundError("Tax rule not found");

    if (
      parsed.data.decision === "APPROVED" &&
      rule.document.reviewStatus !== ReviewStatus.APPROVED
    ) {
      throw new ForbiddenError(
        "Cannot approve a TaxRule whose underlying RegulatoryDocument is not APPROVED.",
      );
    }

    const updated = await tx.taxRule.update({
      where: { id: rule.id },
      data: {
        approvalStatus: parsed.data.decision as ReviewStatus,
        approvedByUserId: ctx.userId,
        approvedAt: new Date(),
        notes: parsed.data.notes,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "tax.rule_reviewed",
      entityType: "TaxRule",
      entityId: updated.id,
      metadata: {
        ruleCode: updated.ruleCode,
        decision: parsed.data.decision,
        notes: parsed.data.notes,
      },
    });

    return updated;
  });
}

/**
 * Evaluates ONLY human-APPROVED tax rules effective on `asOfDate`.
 * Unverified or PENDING rules are strictly excluded.
 */
export async function resolveEffectiveTaxRule(options: {
  taxCategory: string;
  taxpayerCategory: TaxpayerCategory;
  asOfDate: Date;
}) {
  return prisma.taxRule.findFirst({
    where: {
      taxCategory: options.taxCategory.toUpperCase(),
      taxpayerCategory: options.taxpayerCategory,
      approvalStatus: ReviewStatus.APPROVED,
      effectiveFrom: { lte: options.asOfDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: options.asOfDate } }],
      document: { reviewStatus: ReviewStatus.APPROVED },
    },
    include: {
      document: {
        select: {
          id: true,
          title: true,
          documentIdentifier: true,
          originalUrl: true,
          source: { select: { name: true } },
        },
      },
      provision: { select: { articleNumber: true, heading: true } },
    },
    orderBy: { effectiveFrom: "desc" },
  });
}

export async function calculateVerifiedTax(options: {
  amountEtb: Decimal.Value;
  taxCategory: string;
  taxpayerCategory: TaxpayerCategory;
  asOfDate: Date;
}) {
  const rule = await resolveEffectiveTaxRule({
    taxCategory: options.taxCategory,
    taxpayerCategory: options.taxpayerCategory,
    asOfDate: options.asOfDate,
  });

  if (!rule) {
    return {
      status: "NO_VERIFIED_RULE" as const,
      taxAmountEtb: null,
      message: `No human-approved Ethiopian tax rule is active for ${options.taxCategory} (${options.taxpayerCategory}) as of ${options.asOfDate.toISOString().slice(0, 10)}. Verification required.`,
      rule: null,
    };
  }

  const base = toDecimal(options.amountEtb);
  let taxAmount = new Decimal(0);

  if (rule.calculationMethod === TaxCalculationMethod.PERCENTAGE) {
    if (rule.thresholdEtb && base.lt(toDecimal(rule.thresholdEtb))) {
      taxAmount = new Decimal(0);
    } else {
      taxAmount = roundEtb(
        divMoney(mulMoney(base, toDecimal(rule.ratePercent ?? 0)), 100),
      );
    }
  } else if (rule.calculationMethod === TaxCalculationMethod.FIXED_ETB) {
    taxAmount = roundEtb(toDecimal(rule.thresholdEtb ?? 0));
  }

  return {
    status: "CALCULATED" as const,
    taxAmountEtb: taxAmount.toFixed(2),
    message: `Calculated under approved rule '${rule.name}' (${rule.ruleCode}).`,
    rule: {
      id: rule.id,
      ruleCode: rule.ruleCode,
      name: rule.name,
      effectiveFrom: rule.effectiveFrom.toISOString().slice(0, 10),
      documentTitle: rule.document.title,
      documentIdentifier: rule.document.documentIdentifier,
      articleNumber: rule.provision?.articleNumber ?? null,
      sourceName: rule.document.source.name,
    },
  };
}

export async function listTaxPeriods(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.ORG_READ);
  return prisma.taxPeriod.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { filingDueDate: "asc" },
  });
}

export async function createTaxPeriod(
  ctx: ActorContext,
  rawInput: z.input<typeof createTaxPeriodSchema>,
) {
  assertPermission(ctx, PERMISSIONS.FINANCE_WRITE);
  const parsed = createTaxPeriodSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid tax period", parsed.error.flatten());
  }

  const dualStart = formatDualDate(parsed.data.startDate);
  const dualEnd = formatDualDate(parsed.data.endDate);

  return prisma.$transaction(async (tx) => {
    const period = await tx.taxPeriod.create({
      data: {
        organizationId: ctx.organizationId,
        taxCategory: parsed.data.taxCategory.toUpperCase(),
        periodLabel: parsed.data.periodLabel,
        ethiopianPeriodLabel: `${dualStart.ethiopian} – ${dualEnd.ethiopian}`,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        filingDueDate: parsed.data.filingDueDate,
        status: TaxPeriodStatus.OPEN,
        notes: parsed.data.notes ?? null,
      },
    });
    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "tax.period_created",
      entityType: "TaxPeriod",
      entityId: period.id,
      metadata: { periodLabel: period.periodLabel, taxCategory: period.taxCategory },
    });
    return period;
  });
}

export async function listRegulatoryAlerts(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.REGULATORY_READ);
  return prisma.regulatoryAlert.findMany({
    where: {
      OR: [{ organizationId: null }, { organizationId: ctx.organizationId }],
    },
    orderBy: [{ isRead: "asc" }, { createdAt: "desc" }],
    take: 30,
  });
}
