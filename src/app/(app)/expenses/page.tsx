import { AccountType } from "@prisma/client";
import { listAccounts } from "@/modules/accounting/coa";
import { listCashAccounts, listExpenses } from "@/modules/finance/service";
import { requireServerActorContext } from "@/modules/identity/cookies";
import { hasPermission, PERMISSIONS } from "@/modules/identity/permissions";
import { ExpensesClient } from "./expenses-client";

export default async function ExpensesPage() {
  const actor = await requireServerActorContext();
  const canWrite = hasPermission(actor.permissions, PERMISSIONS.FINANCE_WRITE);

  const [expenses, accounts, cashAccounts] = await Promise.all([
    listExpenses(actor).catch(() => []),
    listAccounts(actor).catch(() => []),
    listCashAccounts(actor).catch(() => []),
  ]);

  const expenseAccounts = accounts.filter(
    (a) => a.type === AccountType.EXPENSE && a.systemRole !== "DIRECT_DELIVERY_COST",
  );

  return (
    <ExpensesClient
      canWrite={canWrite}
      expenses={expenses.map((e) => ({
        id: e.id,
        vendorName: e.vendorName,
        description: e.description,
        categoryName: `${e.categoryAccount.code} ${e.categoryAccount.name}`,
        amountEtb: e.amountEtb.toString(),
        whtRatePercent: e.whtRatePercent.toString(),
        whtWithheldEtb: e.whtWithheldEtb.toString(),
        netPaidEtb: e.netPaidEtb.toString(),
        whtComplianceStatus: e.whtComplianceStatus,
        supplierTin: e.supplierTin ?? null,
        supplierStatus: e.supplierStatus,
        supplyType: e.supplyType,
        status: e.status,
        expenseDate: e.expenseDate.toISOString().slice(0, 10),
      }))}
      expenseAccounts={expenseAccounts.map((a) => ({
        id: a.id,
        label: `${a.code} — ${a.name}`,
      }))}
      cashAccounts={cashAccounts.map((c) => ({ id: c.id, name: c.name }))}
    />
  );
}
