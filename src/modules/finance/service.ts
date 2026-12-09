import {
  AccrualStatus,
  AccountType,
  ExpenseStatus,
  InvoiceStatus,
  JournalStatus,
  PaymentMethod,
  PaymentStatus,
} from "@prisma/client";
import Decimal from "decimal.js";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { addMoney, subMoney, toDecimal, toPrismaDecimal } from "@/lib/money";
import { getSystemAccount } from "@/modules/accounting/coa";
import { postJournalEntryInTx } from "@/modules/accounting/journal";
import { recordAuditEvent } from "@/modules/identity/audit";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";

export const createInvoiceSchema = z.object({
  customerId: z.string().min(1),
  issueDate: z.coerce.date(),
  dueDate: z.coerce.date(),
  description: z.string().trim().min(3).max(300),
  subtotalEtb: z.union([z.string(), z.number()]),
  taxEtb: z.union([z.string(), z.number()]).default("0"),
  isAdvanceBilling: z.boolean().default(true),
});

export const recordPaymentSchema = z.object({
  idempotencyKey: z.string().trim().min(4).max(120),
  cashAccountId: z.string().min(1),
  customerId: z.string().min(1),
  invoiceId: z.string().optional().nullable(),
  amountEtb: z.union([z.string(), z.number()]),
  receivedAt: z.coerce.date(),
  paymentMethod: z.nativeEnum(PaymentMethod),
  referenceNumber: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(400).optional().nullable(),
});

export const payPayeeAccrualSchema = z.object({
  accrualId: z.string().min(1),
  cashAccountId: z.string().min(1),
  whtWithheldEtb: z.union([z.string(), z.number()]).default("0"),
  paidAt: z.coerce.date().optional(),
});

export const recordExpenseSchema = z.object({
  vendorName: z.string().trim().min(2).max(160),
  categoryAccountId: z.string().min(1),
  cashAccountId: z.string().min(1),
  expenseDate: z.coerce.date(),
  description: z.string().trim().min(3).max(400),
  amountEtb: z.union([z.string(), z.number()]),
});

export async function listCashAccounts(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.FINANCE_READ);
  return prisma.cashAccount.findMany({
    where: { organizationId: ctx.organizationId, isActive: true },
    include: { glAccount: { select: { id: true, code: true, name: true } } },
    orderBy: { name: "asc" },
  });
}

export async function listCustomerInvoices(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.FINANCE_READ);
  const invoices = await prisma.customerInvoice.findMany({
    where: { organizationId: ctx.organizationId },
    include: {
      customer: { select: { id: true, name: true, phone: true } },
      allocations: true,
    },
    orderBy: { issueDate: "desc" },
  });

  return invoices.map((inv) => {
    const paid = inv.allocations.reduce(
      (acc, al) => acc.plus(toDecimal(al.amountEtb)),
      new Decimal(0),
    );
    const balance = subMoney(inv.totalEtb, paid);
    return {
      ...inv,
      paidEtb: paid.toFixed(2),
      outstandingEtb: balance.toFixed(2),
    };
  });
}

export async function issueCustomerInvoice(
  ctx: ActorContext,
  rawInput: z.input<typeof createInvoiceSchema>,
) {
  assertPermission(ctx, PERMISSIONS.FINANCE_WRITE);
  const parsed = createInvoiceSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid invoice details", parsed.error.flatten());
  }

  const subtotal = toDecimal(parsed.data.subtotalEtb);
  const tax = toDecimal(parsed.data.taxEtb);
  const total = addMoney(subtotal, tax);
  if (subtotal.lte(0) || tax.isNegative() || total.lte(0)) {
    throw new ValidationError("Invoice subtotal and total must be positive");
  }

  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.findFirst({
      where: { id: parsed.data.customerId, organizationId: ctx.organizationId },
    });
    if (!customer) throw new NotFoundError("Customer not found in organization");

    const count = await tx.customerInvoice.count({
      where: { organizationId: ctx.organizationId },
    });
    const invoiceNumber = `INV-${parsed.data.issueDate.getUTCFullYear()}-${String(count + 1).padStart(5, "0")}`;

    let journalEntryId: string | null = null;
    if (parsed.data.isAdvanceBilling) {
      const [arAcc, unearnedAcc] = await Promise.all([
        getSystemAccount(tx, ctx.organizationId, "AR_DEFAULT"),
        getSystemAccount(tx, ctx.organizationId, "UNEARNED_REVENUE"),
      ]);
      const je = await postJournalEntryInTx(tx, ctx, {
        entryDate: parsed.data.issueDate,
        description: `Advance invoice ${invoiceNumber} — ${customer.name}`,
        sourceType: "INVOICE_ISSUED",
        lines: [
          {
            accountId: arAcc.id,
            debitEtb: total.toFixed(4),
            creditEtb: "0",
            description: `Receivable for ${invoiceNumber}`,
            dimensionCustomerId: customer.id,
          },
          {
            accountId: unearnedAcc.id,
            debitEtb: "0",
            creditEtb: total.toFixed(4),
            description: `Unearned revenue obligation for ${invoiceNumber}`,
            dimensionCustomerId: customer.id,
          },
        ],
      });
      journalEntryId = je.id;
    }

    const invoice = await tx.customerInvoice.create({
      data: {
        organizationId: ctx.organizationId,
        invoiceNumber,
        customerId: customer.id,
        issueDate: parsed.data.issueDate,
        dueDate: parsed.data.dueDate,
        description: parsed.data.description,
        subtotalEtb: toPrismaDecimal(subtotal),
        taxEtb: toPrismaDecimal(tax),
        totalEtb: toPrismaDecimal(total),
        status: InvoiceStatus.ISSUED,
        journalEntryId,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "finance.invoice_issued",
      entityType: "CustomerInvoice",
      entityId: invoice.id,
      metadata: {
        invoiceNumber: invoice.invoiceNumber,
        totalEtb: total.toFixed(2),
      },
    });

    return invoice;
  });
}

export async function listPayments(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.FINANCE_READ);
  return prisma.payment.findMany({
    where: { organizationId: ctx.organizationId },
    include: {
      customer: { select: { id: true, name: true } },
      cashAccount: { select: { id: true, name: true, accountType: true } },
      allocations: {
        include: { invoice: { select: { id: true, invoiceNumber: true } } },
      },
    },
    orderBy: { receivedAt: "desc" },
  });
}

/**
 * Records a customer ETB payment with strict idempotency protection.
 * Cash received NEVER posts directly to Revenue: it settles Accounts Receivable
 * (if tied to an invoice) or credits Unearned / Deferred Revenue (advance deposit).
 */
export async function recordPayment(
  ctx: ActorContext,
  rawInput: z.input<typeof recordPaymentSchema>,
) {
  assertPermission(ctx, PERMISSIONS.FINANCE_WRITE);
  const parsed = recordPaymentSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid payment details", parsed.error.flatten());
  }

  const amount = toDecimal(parsed.data.amountEtb);
  if (amount.lte(0)) {
    throw new ValidationError("Payment amount must be greater than zero");
  }

  return prisma.$transaction(async (tx) => {
    const duplicate = await tx.payment.findUnique({
      where: {
        organizationId_idempotencyKey: {
          organizationId: ctx.organizationId,
          idempotencyKey: parsed.data.idempotencyKey,
        },
      },
    });
    if (duplicate) {
      throw new ConflictError(
        `Duplicate payment blocked for idempotencyKey '${parsed.data.idempotencyKey}'`,
      );
    }

    const [cashAccount, customer] = await Promise.all([
      tx.cashAccount.findFirst({
        where: {
          id: parsed.data.cashAccountId,
          organizationId: ctx.organizationId,
          isActive: true,
        },
      }),
      tx.customer.findFirst({
        where: { id: parsed.data.customerId, organizationId: ctx.organizationId },
      }),
    ]);

    if (!cashAccount) throw new NotFoundError("Cash account not found in organization");
    if (!customer) throw new NotFoundError("Customer not found in organization");

    const cashGlId =
      cashAccount.glAccountId ??
      (await getSystemAccount(tx, ctx.organizationId, "BANK_DEFAULT")).id;

    let creditAccountId: string;
    let allocatedToInvoice = false;
    let invoiceToUpdate: {
      id: string;
      invoiceNumber: string;
      totalEtb: Decimal;
      alreadyPaid: Decimal;
    } | null = null;

    if (parsed.data.invoiceId) {
      const inv = await tx.customerInvoice.findFirst({
        where: { id: parsed.data.invoiceId, organizationId: ctx.organizationId },
        include: { allocations: true },
      });
      if (!inv) throw new NotFoundError("Invoice not found in organization");
      if (inv.status === InvoiceStatus.VOID || inv.status === InvoiceStatus.PAID) {
        throw new ValidationError(`Cannot allocate payment to ${inv.status} invoice`);
      }

      const alreadyPaid = inv.allocations.reduce(
        (acc, al) => acc.plus(toDecimal(al.amountEtb)),
        new Decimal(0),
      );
      const remaining = subMoney(inv.totalEtb, alreadyPaid);
      if (amount.gt(remaining)) {
        throw new ValidationError(
          `Payment (${amount.toFixed(2)}) exceeds invoice outstanding balance (${remaining.toFixed(2)})`,
        );
      }

      creditAccountId = (await getSystemAccount(tx, ctx.organizationId, "AR_DEFAULT")).id;
      allocatedToInvoice = true;
      invoiceToUpdate = {
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        totalEtb: toDecimal(inv.totalEtb),
        alreadyPaid,
      };
    } else {
      creditAccountId = (
        await getSystemAccount(tx, ctx.organizationId, "UNEARNED_REVENUE")
      ).id;
    }

    const journalEntry = await postJournalEntryInTx(tx, ctx, {
      entryDate: parsed.data.receivedAt,
      description: invoiceToUpdate
        ? `Payment received from ${customer.name} for ${invoiceToUpdate.invoiceNumber}`
        : `Advance deposit received from ${customer.name}`,
      sourceType: "PAYMENT_RECEIVED",
      lines: [
        {
          accountId: cashGlId,
          debitEtb: amount.toFixed(4),
          creditEtb: "0",
          description: `Cash receipt via ${parsed.data.paymentMethod}`,
          dimensionCustomerId: customer.id,
        },
        {
          accountId: creditAccountId,
          debitEtb: "0",
          creditEtb: amount.toFixed(4),
          description: allocatedToInvoice
            ? "Settle accounts receivable"
            : "Record unearned / deferred revenue liability",
          dimensionCustomerId: customer.id,
        },
      ],
    });

    const payment = await tx.payment.create({
      data: {
        organizationId: ctx.organizationId,
        idempotencyKey: parsed.data.idempotencyKey,
        cashAccountId: cashAccount.id,
        customerId: customer.id,
        amountEtb: toPrismaDecimal(amount),
        receivedAt: parsed.data.receivedAt,
        paymentMethod: parsed.data.paymentMethod,
        referenceNumber: parsed.data.referenceNumber ?? null,
        notes: parsed.data.notes ?? null,
        status: allocatedToInvoice ? PaymentStatus.ALLOCATED : PaymentStatus.RECORDED,
        journalEntryId: journalEntry.id,
        allocations: {
          create: {
            organizationId: ctx.organizationId,
            invoiceId: invoiceToUpdate?.id ?? null,
            amountEtb: toPrismaDecimal(amount),
            isAdvance: !allocatedToInvoice,
          },
        },
      },
      include: { allocations: true },
    });

    if (invoiceToUpdate) {
      const nextPaid = invoiceToUpdate.alreadyPaid.plus(amount);
      await tx.customerInvoice.update({
        where: { id: invoiceToUpdate.id },
        data: {
          status: nextPaid.gte(invoiceToUpdate.totalEtb)
            ? InvoiceStatus.PAID
            : InvoiceStatus.PARTIALLY_PAID,
        },
      });
    }

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "finance.payment_recorded",
      entityType: "Payment",
      entityId: payment.id,
      metadata: {
        amountEtb: amount.toFixed(2),
        paymentMethod: payment.paymentMethod,
        isAdvance: !allocatedToInvoice,
        idempotencyKey: payment.idempotencyKey,
      },
    });

    return { payment, journalEntry };
  });
}

export async function listPayeeAccruals(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.FINANCE_READ);
  return prisma.payeeAccrual.findMany({
    where: { organizationId: ctx.organizationId },
    include: {
      payee: { select: { id: true, fullName: true, payeeType: true } },
      payoutPolicy: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
  });
}

export async function payPayeeAccrual(
  ctx: ActorContext,
  rawInput: z.input<typeof payPayeeAccrualSchema>,
) {
  assertPermission(ctx, PERMISSIONS.FINANCE_APPROVE);
  const parsed = payPayeeAccrualSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid payout details", parsed.error.flatten());
  }

  const wht = toDecimal(parsed.data.whtWithheldEtb);
  if (wht.isNegative()) {
    throw new ValidationError("Withholding tax cannot be negative");
  }

  return prisma.$transaction(async (tx) => {
    const accrual = await tx.payeeAccrual.findFirst({
      where: {
        id: parsed.data.accrualId,
        organizationId: ctx.organizationId,
      },
      include: { payee: true },
    });
    if (!accrual) throw new NotFoundError("Payee accrual record not found");
    if (accrual.status === AccrualStatus.PAID) {
      throw new ConflictError("Payee accrual has already been paid");
    }

    const grossPayable = toDecimal(accrual.payableEtb);
    if (wht.gt(grossPayable)) {
      throw new ValidationError("WHT withheld cannot exceed payable amount");
    }
    const netCashPaid = subMoney(grossPayable, wht);

    const cashAccount = await tx.cashAccount.findFirst({
      where: { id: parsed.data.cashAccountId, organizationId: ctx.organizationId },
    });
    if (!cashAccount) throw new NotFoundError("Cash account not found in organization");

    const cashGlId =
      cashAccount.glAccountId ??
      (await getSystemAccount(tx, ctx.organizationId, "BANK_DEFAULT")).id;
    const accruedPayAcc = await getSystemAccount(
      tx,
      ctx.organizationId,
      "ACCRUED_PAYABLE",
    );

    const lines = [
      {
        accountId: accruedPayAcc.id,
        debitEtb: grossPayable.toFixed(4),
        creditEtb: "0",
        description: `Settle accrued payable for ${accrual.payee.fullName}`,
        dimensionPayeeId: accrual.payeeId,
      },
      {
        accountId: cashGlId,
        debitEtb: "0",
        creditEtb: netCashPaid.toFixed(4),
        description: `Net cash payout to ${accrual.payee.fullName}`,
        dimensionPayeeId: accrual.payeeId,
      },
    ];

    if (wht.gt(0)) {
      const taxAcc = await getSystemAccount(tx, ctx.organizationId, "TAX_PAYABLE");
      lines.push({
        accountId: taxAcc.id,
        debitEtb: "0",
        creditEtb: wht.toFixed(4),
        description: `WHT withheld from ${accrual.payee.fullName}`,
        dimensionPayeeId: accrual.payeeId,
      });
    }

    const paidAt = parsed.data.paidAt ?? new Date();
    const journalEntry = await postJournalEntryInTx(tx, ctx, {
      entryDate: paidAt,
      description: `Payout — ${accrual.payee.fullName}`,
      sourceType: "PAYEE_PAYOUT",
      sourceId: accrual.id,
      lines,
    });

    const updated = await tx.payeeAccrual.update({
      where: { id: accrual.id },
      data: {
        status: AccrualStatus.PAID,
        whtWithheldEtb: toPrismaDecimal(wht),
        paidAt,
        payoutJournalEntryId: journalEntry.id,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "finance.payee_paid",
      entityType: "PayeeAccrual",
      entityId: accrual.id,
      metadata: {
        payeeName: accrual.payee.fullName,
        grossPayableEtb: grossPayable.toFixed(2),
        whtWithheldEtb: wht.toFixed(2),
        netCashPaidEtb: netCashPaid.toFixed(2),
      },
    });

    return { accrual: updated, journalEntry };
  });
}

export async function listExpenses(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.FINANCE_READ);
  return prisma.expense.findMany({
    where: { organizationId: ctx.organizationId },
    include: {
      categoryAccount: { select: { id: true, code: true, name: true } },
      cashAccount: { select: { id: true, name: true } },
    },
    orderBy: { expenseDate: "desc" },
  });
}

export async function recordExpense(
  ctx: ActorContext,
  rawInput: z.input<typeof recordExpenseSchema>,
) {
  assertPermission(ctx, PERMISSIONS.FINANCE_WRITE);
  const parsed = recordExpenseSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid expense details", parsed.error.flatten());
  }

  const amount = toDecimal(parsed.data.amountEtb);
  if (amount.lte(0)) {
    throw new ValidationError("Expense amount must be greater than zero");
  }

  return prisma.$transaction(async (tx) => {
    const [categoryAcc, cashAccount] = await Promise.all([
      tx.account.findFirst({
        where: {
          id: parsed.data.categoryAccountId,
          organizationId: ctx.organizationId,
          type: AccountType.EXPENSE,
        },
      }),
      tx.cashAccount.findFirst({
        where: { id: parsed.data.cashAccountId, organizationId: ctx.organizationId },
      }),
    ]);

    if (!categoryAcc) throw new NotFoundError("Expense GL account not found");
    if (!cashAccount) throw new NotFoundError("Cash account not found");

    const cashGlId =
      cashAccount.glAccountId ??
      (await getSystemAccount(tx, ctx.organizationId, "BANK_DEFAULT")).id;

    const journalEntry = await postJournalEntryInTx(tx, ctx, {
      entryDate: parsed.data.expenseDate,
      description: `Expense: ${parsed.data.vendorName} — ${parsed.data.description}`,
      sourceType: "EXPENSE",
      lines: [
        {
          accountId: categoryAcc.id,
          debitEtb: amount.toFixed(4),
          creditEtb: "0",
          description: parsed.data.description,
        },
        {
          accountId: cashGlId,
          debitEtb: "0",
          creditEtb: amount.toFixed(4),
          description: `Paid via ${cashAccount.name}`,
        },
      ],
    });

    const expense = await tx.expense.create({
      data: {
        organizationId: ctx.organizationId,
        vendorName: parsed.data.vendorName,
        categoryAccountId: categoryAcc.id,
        cashAccountId: cashAccount.id,
        expenseDate: parsed.data.expenseDate,
        description: parsed.data.description,
        amountEtb: toPrismaDecimal(amount),
        status: ExpenseStatus.PAID,
        journalEntryId: journalEntry.id,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "finance.expense_recorded",
      entityType: "Expense",
      entityId: expense.id,
      metadata: {
        vendorName: expense.vendorName,
        amountEtb: amount.toFixed(2),
        category: categoryAcc.name,
      },
    });

    return { expense, journalEntry };
  });
}

export async function getExecutiveMetrics(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.ORG_READ);

  const [
    accounts,
    lines,
    paymentsAgg,
    accrualsAgg,
    customersCount,
    payeesCount,
    completedDeliveriesCount,
  ] = await Promise.all([
    prisma.account.findMany({
      where: { organizationId: ctx.organizationId, isActive: true },
    }),
    prisma.journalEntryLine.findMany({
      where: {
        organizationId: ctx.organizationId,
        journalEntry: { status: { in: [JournalStatus.POSTED, JournalStatus.REVERSED] } },
      },
      select: { accountId: true, debitEtb: true, creditEtb: true },
    }),
    prisma.payment.aggregate({
      where: {
        organizationId: ctx.organizationId,
        status: { not: PaymentStatus.REVERSED },
      },
      _sum: { amountEtb: true },
    }),
    prisma.payeeAccrual.aggregate({
      where: {
        organizationId: ctx.organizationId,
        status: { not: AccrualStatus.REVERSED },
      },
      _sum: { companyMarginEtb: true },
    }),
    prisma.customer.count({
      where: { organizationId: ctx.organizationId, status: "ACTIVE" },
    }),
    prisma.payee.count({
      where: { organizationId: ctx.organizationId, status: "ACTIVE" },
    }),
    prisma.deliveryRecord.count({
      where: { organizationId: ctx.organizationId, status: "COMPLETED" },
    }),
  ]);

  const byRole = new Map<string, Decimal>();
  const accountMap = new Map(accounts.map((a) => [a.id, a]));

  let revenueTotal = new Decimal(0);
  let expenseTotal = new Decimal(0);

  for (const l of lines) {
    const acc = accountMap.get(l.accountId);
    if (!acc) continue;
    const net =
      acc.normalBalance === "DEBIT"
        ? toDecimal(l.debitEtb).minus(toDecimal(l.creditEtb))
        : toDecimal(l.creditEtb).minus(toDecimal(l.debitEtb));

    if (acc.systemRole) {
      byRole.set(acc.systemRole, (byRole.get(acc.systemRole) ?? new Decimal(0)).plus(net));
    }
    if (acc.type === "REVENUE") revenueTotal = revenueTotal.plus(net);
    if (acc.type === "EXPENSE") expenseTotal = expenseTotal.plus(net);
  }

  const cashPosition = (byRole.get("CASH_ON_HAND") ?? new Decimal(0)).plus(
    byRole.get("BANK_DEFAULT") ?? new Decimal(0),
  );
  const outstandingReceivables = byRole.get("AR_DEFAULT") ?? new Decimal(0);
  const unearnedRevenue = byRole.get("UNEARNED_REVENUE") ?? new Decimal(0);
  const accruedPayables = byRole.get("ACCRUED_PAYABLE") ?? new Decimal(0);
  const directDeliveryCost = byRole.get("DIRECT_DELIVERY_COST") ?? new Decimal(0);
  const operatingExpenses = expenseTotal.minus(directDeliveryCost);
  const netProfit = revenueTotal.minus(expenseTotal);

  return {
    cashPositionEtb: cashPosition.toFixed(2),
    cashCollectedEtb: toDecimal(paymentsAgg._sum.amountEtb ?? 0).toFixed(2),
    revenueEarnedEtb: revenueTotal.toFixed(2),
    outstandingReceivablesEtb: outstandingReceivables.toFixed(2),
    unearnedRevenueEtb: unearnedRevenue.toFixed(2),
    accruedPayablesEtb: accruedPayables.toFixed(2),
    companyMarginEtb: toDecimal(accrualsAgg._sum.companyMarginEtb ?? 0).toFixed(2),
    operatingExpensesEtb: operatingExpenses.toFixed(2),
    netProfitEtb: netProfit.toFixed(2),
    activeCustomersCount: customersCount,
    activePayeesCount: payeesCount,
    completedDeliveriesCount,
  };
}
