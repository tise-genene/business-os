import {
  BillingModel,
  CustomerType,
  DeliveryStatus,
  PayeeType,
  PayoutCalculationType,
} from "@prisma/client";
import Decimal from "decimal.js";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import {
  divMoney,
  mulMoney,
  roundEtb,
  subMoney,
  toDecimal,
  toPrismaDecimal,
} from "@/lib/money";
import { getSystemAccount } from "@/modules/accounting/coa";
import { postJournalEntryInTx } from "@/modules/accounting/journal";
import { recordAuditEvent } from "@/modules/identity/audit";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";

export const createCustomerSchema = z.object({
  name: z.string().trim().min(2).max(160),
  customerType: z.nativeEnum(CustomerType).default(CustomerType.BUSINESS),
  contactPerson: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().min(6).max(40),
  email: z.string().trim().email().optional().nullable(),
  tinNumber: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(240).optional().nullable(),
  preferredLanguage: z.string().trim().max(40).default("English"),
});

export const createPayeeSchema = z.object({
  fullName: z.string().trim().min(2).max(120),
  payeeType: z.nativeEnum(PayeeType).default(PayeeType.CONTRACTOR),
  roleTitle: z.string().trim().max(120).optional().nullable(),
  phone: z.string().trim().min(6).max(40),
  email: z.string().trim().email().optional().nullable(),
  tinNumber: z.string().trim().max(40).optional().nullable(),
  bankName: z.string().trim().max(100).optional().nullable(),
  bankAccountNumber: z.string().trim().max(60).optional().nullable(),
});

export const createPayoutPolicySchema = z.object({
  name: z.string().trim().min(2).max(120),
  calculationType: z.nativeEnum(PayoutCalculationType),
  companySharePercent: z.union([z.string(), z.number()]).optional().nullable(),
  payeeSharePercent: z.union([z.string(), z.number()]).optional().nullable(),
  fixedPayeeAmountEtb: z.union([z.string(), z.number()]).optional().nullable(),
  effectiveFrom: z.coerce.date(),
  effectiveTo: z.coerce.date().optional().nullable(),
});

export const createContractSchema = z.object({
  customerId: z.string().min(1),
  payeeId: z.string().optional().nullable(),
  payoutPolicyId: z.string().optional().nullable(),
  title: z.string().trim().min(2).max(160),
  unitLabel: z.string().trim().min(1).max(40).default("Unit"),
  unitPriceEtb: z.union([z.string(), z.number()]),
  billingModel: z.nativeEnum(BillingModel).default(BillingModel.PREPAID_DEFERRED),
  effectiveFrom: z.coerce.date(),
});

export const scheduleDeliverySchema = z.object({
  contractId: z.string().min(1),
  scheduledDate: z.coerce.date(),
  quantity: z.union([z.string(), z.number()]).default("1"),
  notes: z.string().trim().max(400).optional().nullable(),
});

export const completeDeliverySchema = z.object({
  deliveryId: z.string().min(1),
  delivered: z.boolean().default(true),
  notes: z.string().trim().max(500).optional().nullable(),
});

export function computePayoutSplit(
  policy: {
    calculationType: PayoutCalculationType;
    companySharePercent: Decimal.Value | null;
    payeeSharePercent: Decimal.Value | null;
    fixedPayeeAmountEtb: Decimal.Value | null;
  },
  grossValueEtb: Decimal,
  quantity: Decimal,
): { companyMarginEtb: Decimal; payableEtb: Decimal } {
  if (policy.calculationType === PayoutCalculationType.PERCENTAGE_SPLIT) {
    const payeePct = toDecimal(policy.payeeSharePercent ?? 0);
    const companyPct = toDecimal(policy.companySharePercent ?? 0);
    if (!payeePct.plus(companyPct).equals(new Decimal(100))) {
      throw new ValidationError("Percentage split policy must sum to 100%");
    }
    const payableEtb = roundEtb(
      divMoney(mulMoney(grossValueEtb, payeePct), 100),
    );
    const companyMarginEtb = subMoney(grossValueEtb, payableEtb);
    return { companyMarginEtb, payableEtb };
  }

  const fixedPerUnit = toDecimal(policy.fixedPayeeAmountEtb ?? 0);
  const rawPayable = roundEtb(mulMoney(fixedPerUnit, quantity));
  if (rawPayable.gt(grossValueEtb)) {
    throw new ValidationError(
      "Fixed payee payout exceeds gross delivery value for this contract",
    );
  }
  return {
    payableEtb: rawPayable,
    companyMarginEtb: subMoney(grossValueEtb, rawPayable),
  };
}

export async function listCustomers(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.OPERATIONS_READ);
  return prisma.customer.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { name: "asc" },
  });
}

export async function createCustomer(
  ctx: ActorContext,
  rawInput: z.input<typeof createCustomerSchema>,
) {
  assertPermission(ctx, PERMISSIONS.OPERATIONS_WRITE);
  const parsed = createCustomerSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid customer details", parsed.error.flatten());
  }

  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.create({
      data: {
        organizationId: ctx.organizationId,
        name: parsed.data.name,
        customerType: parsed.data.customerType,
        contactPerson: parsed.data.contactPerson ?? null,
        phone: parsed.data.phone,
        email: parsed.data.email ?? null,
        tinNumber: parsed.data.tinNumber ?? null,
        address: parsed.data.address ?? null,
        preferredLanguage: parsed.data.preferredLanguage,
      },
    });
    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "operations.customer_created",
      entityType: "Customer",
      entityId: customer.id,
      metadata: { name: customer.name, customerType: customer.customerType },
    });
    return customer;
  });
}

export async function listPayees(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.OPERATIONS_READ);
  return prisma.payee.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { fullName: "asc" },
  });
}

export async function createPayee(
  ctx: ActorContext,
  rawInput: z.input<typeof createPayeeSchema>,
) {
  assertPermission(ctx, PERMISSIONS.OPERATIONS_WRITE);
  const parsed = createPayeeSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid team member / contractor details", parsed.error.flatten());
  }

  return prisma.$transaction(async (tx) => {
    const payee = await tx.payee.create({
      data: {
        organizationId: ctx.organizationId,
        fullName: parsed.data.fullName,
        payeeType: parsed.data.payeeType,
        roleTitle: parsed.data.roleTitle ?? null,
        phone: parsed.data.phone,
        email: parsed.data.email ?? null,
        tinNumber: parsed.data.tinNumber ?? null,
        bankName: parsed.data.bankName ?? null,
        bankAccountNumber: parsed.data.bankAccountNumber ?? null,
      },
    });
    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "operations.payee_created",
      entityType: "Payee",
      entityId: payee.id,
      metadata: { fullName: payee.fullName, payeeType: payee.payeeType },
    });
    return payee;
  });
}

export async function listPayoutPolicies(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.FINANCE_READ);
  return prisma.payoutPolicy.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { effectiveFrom: "desc" },
  });
}

export async function createPayoutPolicy(
  ctx: ActorContext,
  rawInput: z.input<typeof createPayoutPolicySchema>,
) {
  assertPermission(ctx, PERMISSIONS.FINANCE_WRITE);
  const parsed = createPayoutPolicySchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid payout policy", parsed.error.flatten());
  }

  if (parsed.data.calculationType === PayoutCalculationType.PERCENTAGE_SPLIT) {
    const comp = toDecimal(parsed.data.companySharePercent ?? 0);
    const payee = toDecimal(parsed.data.payeeSharePercent ?? 0);
    if (!comp.plus(payee).equals(new Decimal(100)) || comp.isNegative() || payee.isNegative()) {
      throw new ValidationError(
        "Company share and payee share percentages must be non-negative and sum to 100%",
      );
    }
  } else {
    const fixed = toDecimal(parsed.data.fixedPayeeAmountEtb ?? 0);
    if (fixed.lte(0)) {
      throw new ValidationError("Fixed payout amount per unit must be positive");
    }
  }

  return prisma.$transaction(async (tx) => {
    const policy = await tx.payoutPolicy.create({
      data: {
        organizationId: ctx.organizationId,
        name: parsed.data.name,
        calculationType: parsed.data.calculationType,
        companySharePercent:
          parsed.data.companySharePercent != null
            ? toPrismaDecimal(parsed.data.companySharePercent)
            : null,
        payeeSharePercent:
          parsed.data.payeeSharePercent != null
            ? toPrismaDecimal(parsed.data.payeeSharePercent)
            : null,
        fixedPayeeAmountEtb:
          parsed.data.fixedPayeeAmountEtb != null
            ? toPrismaDecimal(parsed.data.fixedPayeeAmountEtb)
            : null,
        effectiveFrom: parsed.data.effectiveFrom,
        effectiveTo: parsed.data.effectiveTo ?? null,
      },
    });
    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "finance.payout_policy_created",
      entityType: "PayoutPolicy",
      entityId: policy.id,
      metadata: { name: policy.name, calculationType: policy.calculationType },
    });
    return policy;
  });
}

export async function listContracts(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.OPERATIONS_READ);
  return prisma.contract.findMany({
    where: { organizationId: ctx.organizationId },
    include: {
      customer: { select: { id: true, name: true, customerType: true } },
      payee: { select: { id: true, fullName: true, payeeType: true } },
      payoutPolicy: { select: { id: true, name: true, calculationType: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function createContract(
  ctx: ActorContext,
  rawInput: z.input<typeof createContractSchema>,
) {
  assertPermission(ctx, PERMISSIONS.OPERATIONS_WRITE);
  const parsed = createContractSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid contract details", parsed.error.flatten());
  }

  const unitPrice = toDecimal(parsed.data.unitPriceEtb);
  if (unitPrice.lte(0)) {
    throw new ValidationError("Unit price must be greater than zero");
  }

  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.findFirst({
      where: { id: parsed.data.customerId, organizationId: ctx.organizationId },
    });
    if (!customer) throw new NotFoundError("Customer not found in organization");

    if (parsed.data.payeeId) {
      const payee = await tx.payee.findFirst({
        where: { id: parsed.data.payeeId, organizationId: ctx.organizationId },
      });
      if (!payee) throw new NotFoundError("Payee not found in organization");
    }

    if (parsed.data.payoutPolicyId) {
      const policy = await tx.payoutPolicy.findFirst({
        where: { id: parsed.data.payoutPolicyId, organizationId: ctx.organizationId },
      });
      if (!policy) throw new NotFoundError("Payout policy not found in organization");
    }

    const contract = await tx.contract.create({
      data: {
        organizationId: ctx.organizationId,
        customerId: customer.id,
        payeeId: parsed.data.payeeId ?? null,
        payoutPolicyId: parsed.data.payoutPolicyId ?? null,
        title: parsed.data.title,
        unitLabel: parsed.data.unitLabel,
        unitPriceEtb: toPrismaDecimal(unitPrice),
        billingModel: parsed.data.billingModel,
        effectiveFrom: parsed.data.effectiveFrom,
      },
      include: { customer: true, payee: true, payoutPolicy: true },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "operations.contract_created",
      entityType: "Contract",
      entityId: contract.id,
      metadata: {
        customerName: customer.name,
        title: contract.title,
        unitPriceEtb: unitPrice.toFixed(2),
      },
    });

    return contract;
  });
}

export async function listDeliveries(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.OPERATIONS_READ);
  return prisma.deliveryRecord.findMany({
    where: { organizationId: ctx.organizationId },
    include: {
      contract: {
        include: {
          customer: { select: { id: true, name: true } },
          payee: { select: { id: true, fullName: true } },
        },
      },
      accrual: true,
    },
    orderBy: { scheduledDate: "desc" },
    take: 50,
  });
}

export async function scheduleDelivery(
  ctx: ActorContext,
  rawInput: z.input<typeof scheduleDeliverySchema>,
) {
  assertPermission(ctx, PERMISSIONS.OPERATIONS_WRITE);
  const parsed = scheduleDeliverySchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid delivery schedule", parsed.error.flatten());
  }

  const quantity = toDecimal(parsed.data.quantity);
  if (quantity.lte(0)) {
    throw new ValidationError("Delivery quantity must be positive");
  }

  return prisma.$transaction(async (tx) => {
    const contract = await tx.contract.findFirst({
      where: {
        id: parsed.data.contractId,
        organizationId: ctx.organizationId,
      },
    });
    if (!contract) {
      throw new NotFoundError("Contract not found in organization");
    }

    const delivery = await tx.deliveryRecord.create({
      data: {
        organizationId: ctx.organizationId,
        contractId: contract.id,
        scheduledDate: parsed.data.scheduledDate,
        quantity: toPrismaDecimal(quantity),
        notes: parsed.data.notes ?? null,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "operations.delivery_scheduled",
      entityType: "DeliveryRecord",
      entityId: delivery.id,
      metadata: {
        contractId: contract.id,
        quantity: quantity.toString(),
      },
    });

    return delivery;
  });
}

/**
 * Verifies service/order delivery completion:
 * - Recognizes earned revenue from Unearned Revenue (prepaid) or Accounts Receivable (on-delivery)
 * - If the contract has an assigned Payee & effective-dated PayoutPolicy, accrues PayeeAccrual
 *   and posts direct delivery cost / accrued payable in the same balanced JournalEntry.
 */
export async function completeDelivery(
  ctx: ActorContext,
  rawInput: z.input<typeof completeDeliverySchema>,
) {
  assertPermission(ctx, PERMISSIONS.OPERATIONS_WRITE);
  const parsed = completeDeliverySchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid delivery completion input", parsed.error.flatten());
  }

  return prisma.$transaction(async (tx) => {
    const delivery = await tx.deliveryRecord.findFirst({
      where: { id: parsed.data.deliveryId, organizationId: ctx.organizationId },
      include: {
        contract: {
          include: {
            customer: true,
            payee: true,
            payoutPolicy: true,
          },
        },
      },
    });

    if (!delivery) {
      throw new NotFoundError("Delivery record not found in organization");
    }
    if (delivery.status !== DeliveryStatus.SCHEDULED) {
      throw new ConflictError(`Delivery record is already ${delivery.status}`);
    }

    if (!parsed.data.delivered) {
      const cancelled = await tx.deliveryRecord.update({
        where: { id: delivery.id },
        data: {
          status: DeliveryStatus.CANCELLED,
          verifiedByUserId: ctx.userId,
          notes: parsed.data.notes ?? delivery.notes,
        },
      });
      await recordAuditEvent(tx, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.userId,
        action: "operations.delivery_cancelled",
        entityType: "DeliveryRecord",
        entityId: delivery.id,
        metadata: {},
      });
      return { delivery: cancelled, accrual: null, journalEntry: null };
    }

    const quantity = toDecimal(delivery.quantity);
    const grossValueEtb = roundEtb(mulMoney(delivery.contract.unitPriceEtb, quantity));
    const deliveryDate = delivery.scheduledDate;

    const [unearnedAcc, arAcc, revenueAcc] = await Promise.all([
      getSystemAccount(tx, ctx.organizationId, "UNEARNED_REVENUE"),
      getSystemAccount(tx, ctx.organizationId, "AR_DEFAULT"),
      getSystemAccount(tx, ctx.organizationId, "OPERATING_REVENUE"),
    ]);

    const debitSourceAcc =
      delivery.contract.billingModel === BillingModel.PREPAID_DEFERRED
        ? unearnedAcc
        : arAcc;

    const journalLines: Array<{
      accountId: string;
      debitEtb: string;
      creditEtb: string;
      description?: string;
      dimensionCustomerId?: string;
      dimensionPayeeId?: string;
    }> = [
      {
        accountId: debitSourceAcc.id,
        debitEtb: grossValueEtb.toFixed(4),
        creditEtb: "0",
        description: `Recognize revenue for ${delivery.contract.title}`,
        dimensionCustomerId: delivery.contract.customerId,
      },
      {
        accountId: revenueAcc.id,
        debitEtb: "0",
        creditEtb: grossValueEtb.toFixed(4),
        description: `Earned operating revenue — ${delivery.contract.customer.name}`,
        dimensionCustomerId: delivery.contract.customerId,
      },
    ];

    let split: { companyMarginEtb: Decimal; payableEtb: Decimal } | null = null;
    if (delivery.contract.payee && delivery.contract.payoutPolicy) {
      const policy = delivery.contract.payoutPolicy;
      if (
        deliveryDate < policy.effectiveFrom ||
        (policy.effectiveTo && deliveryDate > policy.effectiveTo)
      ) {
        throw new ValidationError(
          `Payout policy '${policy.name}' is not effective on ${deliveryDate.toISOString().slice(0, 10)}`,
        );
      }

      split = computePayoutSplit(
        {
          calculationType: policy.calculationType,
          companySharePercent: policy.companySharePercent?.toString() ?? null,
          payeeSharePercent: policy.payeeSharePercent?.toString() ?? null,
          fixedPayeeAmountEtb: policy.fixedPayeeAmountEtb?.toString() ?? null,
        },
        grossValueEtb,
        quantity,
      );

      if (split.payableEtb.gt(0)) {
        const [directCostAcc, accruedPayAcc] = await Promise.all([
          getSystemAccount(tx, ctx.organizationId, "DIRECT_DELIVERY_COST"),
          getSystemAccount(tx, ctx.organizationId, "ACCRUED_PAYABLE"),
        ]);

        journalLines.push(
          {
            accountId: directCostAcc.id,
            debitEtb: split.payableEtb.toFixed(4),
            creditEtb: "0",
            description: `Direct delivery cost — ${delivery.contract.payee.fullName}`,
            dimensionPayeeId: delivery.contract.payee.id,
          },
          {
            accountId: accruedPayAcc.id,
            debitEtb: "0",
            creditEtb: split.payableEtb.toFixed(4),
            description: `Accrued payable to ${delivery.contract.payee.fullName}`,
            dimensionPayeeId: delivery.contract.payee.id,
          },
        );
      }
    }

    const journalEntry = await postJournalEntryInTx(tx, ctx, {
      entryDate: deliveryDate,
      description: `Completed delivery (${delivery.contract.title}) — ${delivery.contract.customer.name}`,
      sourceType: "DELIVERY_COMPLETION",
      sourceId: delivery.id,
      lines: journalLines,
    });

    const accrual =
      delivery.contract.payee && split
        ? await tx.payeeAccrual.create({
            data: {
              organizationId: ctx.organizationId,
              payeeId: delivery.contract.payee.id,
              deliveryRecordId: delivery.id,
              payoutPolicyId: delivery.contract.payoutPolicyId,
              description: `${delivery.contract.title} (${delivery.contract.customer.name})`,
              grossValueEtb: toPrismaDecimal(grossValueEtb),
              companyMarginEtb: toPrismaDecimal(split.companyMarginEtb),
              payableEtb: toPrismaDecimal(split.payableEtb),
            },
          })
        : null;

    const updatedDelivery = await tx.deliveryRecord.update({
      where: { id: delivery.id },
      data: {
        status: DeliveryStatus.COMPLETED,
        verifiedByUserId: ctx.userId,
        completedAt: new Date(),
        journalEntryId: journalEntry.id,
        notes: parsed.data.notes ?? delivery.notes,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "operations.delivery_completed_and_recognized",
      entityType: "DeliveryRecord",
      entityId: delivery.id,
      metadata: {
        grossValueEtb: grossValueEtb.toFixed(2),
        companyMarginEtb: split ? split.companyMarginEtb.toFixed(2) : grossValueEtb.toFixed(2),
        payableEtb: split ? split.payableEtb.toFixed(2) : "0.00",
        journalEntryNumber: journalEntry.entryNumber,
      },
    });

    return { delivery: updatedDelivery, accrual, journalEntry };
  });
}
