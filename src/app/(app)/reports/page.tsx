import { getFinancialStatements } from "@/modules/accounting/reports";
import { requireServerActorContext } from "@/modules/identity/cookies";

export default async function ReportsPage() {
  const actor = await requireServerActorContext();
  const statements = await getFinancialStatements(actor);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Financial Reports</h1>
        <p className="mt-1 text-sm text-slate-600">
          Trial Balance, Profit & Loss, and Balance Sheet computed live from posted ETB ledger entries.
        </p>
      </div>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Profit & Loss Statement (ETB)
          </h2>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between font-medium">
              <span>Total Earned Revenue</span>
              <span>ETB {statements.profitAndLoss.totalRevenue}</span>
            </div>
            <div className="flex justify-between font-medium">
              <span>Total Expenses</span>
              <span>ETB {statements.profitAndLoss.totalExpenses}</span>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-[#1e4d9b]">
              <span>Net Profit</span>
              <span>ETB {statements.profitAndLoss.netProfit}</span>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-slate-900">
              Balance Sheet Summary (ETB)
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                statements.balanceSheet.isBalanced
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-red-50 text-red-700"
              }`}
            >
              {statements.balanceSheet.isBalanced ? "BALANCED" : "UNBALANCED"}
            </span>
          </div>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span>Total Assets</span>
              <span className="font-semibold">
                ETB {statements.balanceSheet.totalAssets}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Total Liabilities</span>
              <span className="font-semibold">
                ETB {statements.balanceSheet.totalLiabilities}
              </span>
            </div>
            <div className="flex justify-between">
              <span>Total Equity (incl. Retained Earnings)</span>
              <span className="font-semibold">
                ETB {statements.balanceSheet.totalEquity}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Trial Balance</h2>
          <span className="text-xs font-semibold text-slate-600">
            Debits: ETB {statements.trialBalance.totalDebits} · Credits: ETB{" "}
            {statements.trialBalance.totalCredits} (
            {statements.trialBalance.isBalanced ? "Balanced" : "Out of Balance"})
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 uppercase text-slate-500">
                <th className="py-2 pr-4">Code</th>
                <th className="py-2 pr-4">Account</th>
                <th className="py-2 pr-4">Type</th>
                <th className="py-2 pr-4 text-right">Debits</th>
                <th className="py-2 pr-4 text-right">Credits</th>
                <th className="py-2 text-right">Net Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {statements.trialBalance.rows.map((row) => (
                <tr key={row.accountId}>
                  <td className="py-2 pr-4 font-mono">{row.code}</td>
                  <td className="py-2 pr-4 font-medium text-slate-900">{row.name}</td>
                  <td className="py-2 pr-4 text-slate-500">{row.type}</td>
                  <td className="py-2 pr-4 text-right font-mono">{row.totalDebits}</td>
                  <td className="py-2 pr-4 text-right font-mono">{row.totalCredits}</td>
                  <td className="py-2 text-right font-mono font-semibold">
                    {row.netBalance}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
