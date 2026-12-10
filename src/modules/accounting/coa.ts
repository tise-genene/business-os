import { AccountType, NormalBalance } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { recordAuditEvent, type DbClient } from "@/modules/identity/audit";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";

export interface DefaultAccountTemplate {
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
  systemRole: string;
}

export const DEFAULT_ETHIOPIAN_COA: DefaultAccountTemplate[] = [
  {
    code: "1010",
    name: "Cash on Hand (ETB)",
    type: AccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    systemRole: "CASH_ON_HAND",
  },
  {
    code: "1020",
    name: "Commercial Bank Account (ETB)",
    type: AccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    systemRole: "BANK_DEFAULT",
  },
  {
    code: "1030",
    name: "Restricted & Reserved Funds (ETB)",
    type: AccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    systemRole: "CASH_RESTRICTED",
  },
  {
    code: "1100",
    name: "Accounts Receivable",
    type: AccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    systemRole: "AR_DEFAULT",
  },
  {
    code: "1200",
    name: "Inventory Asset (ETB)",
    type: AccountType.ASSET,
    normalBalance: NormalBalance.DEBIT,
    systemRole: "INVENTORY_ASSET",
  },
  {
    code: "2010",
    name: "Unearned / Deferred Revenue",
    type: AccountType.LIABILITY,
    normalBalance: NormalBalance.CREDIT,
    systemRole: "UNEARNED_REVENUE",
  },
  {
    code: "2020",
    name: "Accrued Payables & Commissions",
    type: AccountType.LIABILITY,
    normalBalance: NormalBalance.CREDIT,
    systemRole: "ACCRUED_PAYABLE",
  },
  {
    code: "2030",
    name: "Withholding & Tax Payable",
    type: AccountType.LIABILITY,
    normalBalance: NormalBalance.CREDIT,
    systemRole: "TAX_PAYABLE",
  },
  {
    code: "2040",
    name: "Loans & Borrowings Payable",
    type: AccountType.LIABILITY,
    normalBalance: NormalBalance.CREDIT,
    systemRole: "LOANS_PAYABLE",
  },
  {
    code: "3000",
    name: "Owner's Capital & Retained Equity",
    type: AccountType.EQUITY,
    normalBalance: NormalBalance.CREDIT,
    systemRole: "EQUITY_CAPITAL",
  },
  {
    code: "3010",
    name: "Owner Withdrawals & Drawings",
    type: AccountType.EQUITY,
    normalBalance: NormalBalance.DEBIT,
    systemRole: "OWNER_DRAWINGS",
  },
  {
    code: "4010",
    name: "Operating & Service Revenue",
    type: AccountType.REVENUE,
    normalBalance: NormalBalance.CREDIT,
    systemRole: "OPERATING_REVENUE",
  },
  {
    code: "4020",
    name: "Commission & Agency Income",
    type: AccountType.REVENUE,
    normalBalance: NormalBalance.CREDIT,
    systemRole: "COMMISSION_REVENUE",
  },
  {
    code: "5010",
    name: "Direct Delivery & Contractor Cost",
    type: AccountType.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
    systemRole: "DIRECT_DELIVERY_COST",
  },
  {
    code: "5015",
    name: "Cost of Goods Sold",
    type: AccountType.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
    systemRole: "COST_OF_GOODS_SOLD",
  },
  {
    code: "5020",
    name: "Rent & Facilities Expense",
    type: AccountType.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
    systemRole: "RENT_EXPENSE",
  },
  {
    code: "5030",
    name: "Salaries & Administrative Expense",
    type: AccountType.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
    systemRole: "ADMIN_EXPENSE",
  },
  {
    code: "5040",
    name: "Marketing & Outreach Expense",
    type: AccountType.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
    systemRole: "MARKETING_EXPENSE",
  },
  {
    code: "5050",
    name: "Bank Charges & Transaction Fees",
    type: AccountType.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
    systemRole: "BANK_CHARGES_EXPENSE",
  },
  {
    code: "5090",
    name: "General Operating Expense",
    type: AccountType.EXPENSE,
    normalBalance: NormalBalance.DEBIT,
    systemRole: "OPERATING_EXPENSE",
  },
];

export async function ensureDefaultChartOfAccounts(
  db: DbClient,
  organizationId: string,
) {
  const existing = await db.account.findMany({
    where: { organizationId },
    select: { code: true },
  });
  const existingCodes = new Set(existing.map((a) => a.code));

  for (const tpl of DEFAULT_ETHIOPIAN_COA) {
    if (!existingCodes.has(tpl.code)) {
      await db.account.create({
        data: {
          organizationId,
          code: tpl.code,
          name: tpl.name,
          type: tpl.type,
          normalBalance: tpl.normalBalance,
          systemRole: tpl.systemRole,
          isSystem: true,
        },
      });
    }
  }

  // Ensure at least one default CashAccount exists linked to 1020
  const cashCount = await db.cashAccount.count({ where: { organizationId } });
  if (cashCount === 0) {
    const bankAccount = await db.account.findFirst({
      where: { organizationId, systemRole: "BANK_DEFAULT" },
    });
    await db.cashAccount.create({
      data: {
        organizationId,
        name: "Primary Bank Account (ETB)",
        accountType: "BANK",
        institutionName: "Commercial Bank of Ethiopia",
        glAccountId: bankAccount?.id ?? null,
      },
    });
  }
}

export async function getSystemAccount(
  db: DbClient,
  organizationId: string,
  systemRole: string,
) {
  const account = await db.account.findFirst({
    where: { organizationId, systemRole, isActive: true },
  });
  if (!account) {
    throw new NotFoundError(`System GL account '${systemRole}' is not configured`);
  }
  return account;
}

export const createAccountSchema = z.object({
  code: z.string().trim().min(2).max(20),
  name: z.string().trim().min(2).max(120),
  type: z.nativeEnum(AccountType),
  normalBalance: z.nativeEnum(NormalBalance).optional(),
});

export async function listAccounts(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.ACCOUNTING_READ);
  return prisma.account.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { code: "asc" },
  });
}

export async function createAccount(
  ctx: ActorContext,
  rawInput: z.input<typeof createAccountSchema>,
) {
  assertPermission(ctx, PERMISSIONS.ACCOUNTING_POST);
  const parsed = createAccountSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid account details", parsed.error.flatten());
  }

  const defaultNormal =
    parsed.data.type === AccountType.ASSET || parsed.data.type === AccountType.EXPENSE
      ? NormalBalance.DEBIT
      : NormalBalance.CREDIT;

  const existing = await prisma.account.findUnique({
    where: {
      organizationId_code: {
        organizationId: ctx.organizationId,
        code: parsed.data.code,
      },
    },
  });
  if (existing) {
    throw new ConflictError(`Account code ${parsed.data.code} already exists`);
  }

  return prisma.$transaction(async (tx) => {
    const account = await tx.account.create({
      data: {
        organizationId: ctx.organizationId,
        code: parsed.data.code,
        name: parsed.data.name,
        type: parsed.data.type,
        normalBalance: parsed.data.normalBalance ?? defaultNormal,
        isSystem: false,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "accounting.account_created",
      entityType: "Account",
      entityId: account.id,
      metadata: { code: account.code, name: account.name, type: account.type },
    });

    return account;
  });
}
