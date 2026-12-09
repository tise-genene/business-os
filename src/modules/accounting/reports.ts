import { AccountType, JournalStatus, NormalBalance } from "@prisma/client";
import Decimal from "decimal.js";
import { prisma } from "@/lib/db";
import { toDecimal } from "@/lib/money";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";

export interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
  systemRole: string | null;
  totalDebits: string;
  totalCredits: string;
  netBalance: string;
}

export async function getTrialBalance(
  ctx: ActorContext,
  asOfDate?: Date,
): Promise<{
  rows: TrialBalanceRow[];
  totalDebits: string;
  totalCredits: string;
  isBalanced: boolean;
}> {
  assertPermission(ctx, PERMISSIONS.ACCOUNTING_READ);

  const accounts = await prisma.account.findMany({
    where: { organizationId: ctx.organizationId, isActive: true },
    orderBy: { code: "asc" },
  });

  const lines = await prisma.journalEntryLine.findMany({
    where: {
      organizationId: ctx.organizationId,
      journalEntry: {
        status: { in: [JournalStatus.POSTED, JournalStatus.REVERSED] },
        ...(asOfDate ? { entryDate: { lte: asOfDate } } : {}),
      },
    },
    select: {
      accountId: true,
      debitEtb: true,
      creditEtb: true,
    },
  });

  const agg = new Map<string, { debits: Decimal; credits: Decimal }>();
  for (const line of lines) {
    const current = agg.get(line.accountId) ?? {
      debits: new Decimal(0),
      credits: new Decimal(0),
    };
    current.debits = current.debits.plus(toDecimal(line.debitEtb));
    current.credits = current.credits.plus(toDecimal(line.creditEtb));
    agg.set(line.accountId, current);
  }

  let grandDebits = new Decimal(0);
  let grandCredits = new Decimal(0);

  const rows: TrialBalanceRow[] = accounts.map((acc) => {
    const sums = agg.get(acc.id) ?? {
      debits: new Decimal(0),
      credits: new Decimal(0),
    };
    grandDebits = grandDebits.plus(sums.debits);
    grandCredits = grandCredits.plus(sums.credits);

    const net =
      acc.normalBalance === NormalBalance.DEBIT
        ? sums.debits.minus(sums.credits)
        : sums.credits.minus(sums.debits);

    return {
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      type: acc.type,
      normalBalance: acc.normalBalance,
      systemRole: acc.systemRole,
      totalDebits: sums.debits.toFixed(2),
      totalCredits: sums.credits.toFixed(2),
      netBalance: net.toFixed(2),
    };
  });

  return {
    rows,
    totalDebits: grandDebits.toFixed(2),
    totalCredits: grandCredits.toFixed(2),
    isBalanced: grandDebits.equals(grandCredits),
  };
}

export async function getFinancialStatements(
  ctx: ActorContext,
  options?: { fromDate?: Date; toDate?: Date },
) {
  assertPermission(ctx, PERMISSIONS.ACCOUNTING_READ);

  const tbAsOf = await getTrialBalance(ctx, options?.toDate);

  // Period-filtered P&L lines if fromDate is supplied
  const periodLines = await prisma.journalEntryLine.findMany({
    where: {
      organizationId: ctx.organizationId,
      journalEntry: {
        status: { in: [JournalStatus.POSTED, JournalStatus.REVERSED] },
        ...(options?.fromDate || options?.toDate
          ? {
              entryDate: {
                ...(options?.fromDate ? { gte: options.fromDate } : {}),
                ...(options?.toDate ? { lte: options.toDate } : {}),
              },
            }
          : {}),
      },
    },
    include: {
      account: { select: { id: true, code: true, name: true, type: true } },
    },
  });

  const pnlMap = new Map<
    string,
    { code: string; name: string; type: AccountType; amount: Decimal }
  >();
  for (const l of periodLines) {
    if (l.account.type !== AccountType.REVENUE && l.account.type !== AccountType.EXPENSE) {
      continue;
    }
    const existing = pnlMap.get(l.account.id) ?? {
      code: l.account.code,
      name: l.account.name,
      type: l.account.type,
      amount: new Decimal(0),
    };
    const delta =
      l.account.type === AccountType.REVENUE
        ? toDecimal(l.creditEtb).minus(toDecimal(l.debitEtb))
        : toDecimal(l.debitEtb).minus(toDecimal(l.creditEtb));
    existing.amount = existing.amount.plus(delta);
    pnlMap.set(l.account.id, existing);
  }

  const revenueRows = Array.from(pnlMap.values()).filter(
    (r) => r.type === AccountType.REVENUE && !r.amount.isZero(),
  );
  const expenseRows = Array.from(pnlMap.values()).filter(
    (r) => r.type === AccountType.EXPENSE && !r.amount.isZero(),
  );

  const totalRevenue = revenueRows.reduce(
    (acc, r) => acc.plus(r.amount),
    new Decimal(0),
  );
  const totalExpenses = expenseRows.reduce(
    (acc, r) => acc.plus(r.amount),
    new Decimal(0),
  );
  const netProfit = totalRevenue.minus(totalExpenses);

  const assets = tbAsOf.rows.filter((r) => r.type === AccountType.ASSET);
  const liabilities = tbAsOf.rows.filter((r) => r.type === AccountType.LIABILITY);
  const equity = tbAsOf.rows.filter((r) => r.type === AccountType.EQUITY);

  const totalAssets = assets.reduce(
    (acc, r) => acc.plus(toDecimal(r.netBalance)),
    new Decimal(0),
  );
  const totalLiabilities = liabilities.reduce(
    (acc, r) => acc.plus(toDecimal(r.netBalance)),
    new Decimal(0),
  );
  const totalEquityBase = equity.reduce(
    (acc, r) => acc.plus(toDecimal(r.netBalance)),
    new Decimal(0),
  );

  // Cumulative net income rolls into current-period retained earnings on Balance Sheet
  const allRevenueTotal = tbAsOf.rows
    .filter((r) => r.type === AccountType.REVENUE)
    .reduce((acc, r) => acc.plus(toDecimal(r.netBalance)), new Decimal(0));
  const allExpenseTotal = tbAsOf.rows
    .filter((r) => r.type === AccountType.EXPENSE)
    .reduce((acc, r) => acc.plus(toDecimal(r.netBalance)), new Decimal(0));
  const cumulativeRetainedEarnings = allRevenueTotal.minus(allExpenseTotal);
  const totalEquity = totalEquityBase.plus(cumulativeRetainedEarnings);

  return {
    trialBalance: tbAsOf,
    profitAndLoss: {
      revenue: revenueRows.map((r) => ({ ...r, amount: r.amount.toFixed(2) })),
      expenses: expenseRows.map((r) => ({ ...r, amount: r.amount.toFixed(2) })),
      totalRevenue: totalRevenue.toFixed(2),
      totalExpenses: totalExpenses.toFixed(2),
      netProfit: netProfit.toFixed(2),
    },
    balanceSheet: {
      assets,
      liabilities,
      equity,
      cumulativeRetainedEarnings: cumulativeRetainedEarnings.toFixed(2),
      totalAssets: totalAssets.toFixed(2),
      totalLiabilities: totalLiabilities.toFixed(2),
      totalEquity: totalEquity.toFixed(2),
      isBalanced: totalAssets.equals(totalLiabilities.plus(totalEquity)),
    },
  };
}
