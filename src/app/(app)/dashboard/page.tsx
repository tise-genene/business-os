import Link from "next/link";
import { AccountType } from "@prisma/client";
import { AlertTriangle, ShieldCheck } from "lucide-react";
import { prisma } from "@/lib/db";
import { formatEtb } from "@/lib/money";
import { listAccounts } from "@/modules/accounting/coa";
import { getExecutiveMetrics, listCashAccounts } from "@/modules/finance/service";
import { getTenantTerminology } from "@/modules/extensions/service";
import { requireServerActorContext } from "@/modules/identity/cookies";
import { hasPermission, PERMISSIONS } from "@/modules/identity/permissions";
import { listInboxItems } from "@/modules/inbox/service";
import { runDataQualityMonitor } from "@/modules/quality/monitor";
import { CommandInboxClient } from "./command-inbox-client";

export default async function DashboardPage() {
  const actor = await requireServerActorContext();
  const canWrite = hasPermission(actor.permissions, PERMISSIONS.FINANCE_WRITE);

  const [
    metrics,
    inboxItems,
    accounts,
    cashAccounts,
    verifiedSourcesCount,
    alerts,
    qualityReport,
    terminology,
  ] = await Promise.all([
    getExecutiveMetrics(actor),
    listInboxItems(actor).catch(() => []),
    listAccounts(actor).catch(() => []),
    listCashAccounts(actor).catch(() => []),
    prisma.regulatorySource.count({
      where: { verificationStatus: "VERIFIED", isActive: true },
    }),
    prisma.regulatoryAlert.findMany({
      where: {
        OR: [{ organizationId: null }, { organizationId: actor.organizationId }],
      },
      orderBy: { createdAt: "desc" },
      take: 4,
    }),
    runDataQualityMonitor(actor).catch(() => null),
    getTenantTerminology(actor.organizationId),
  ]);

  const expenseAccounts = accounts
    .filter((a) => a.type === AccountType.EXPENSE && a.systemRole !== "DIRECT_DELIVERY_COST")
    .map((a) => ({
      id: a.id,
      label: `${a.code} — ${a.name}`,
      systemRole: a.systemRole,
    }));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Command Inbox & Cash Reality
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Drop CBE/Telebirr SMS or bank CSVs once, track true spendable cash, and stay protected against WHT/VAT exposure.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/copilot"
            className="rounded-lg border border-[#c9a84c]/60 bg-[#fbf7eb] px-3.5 py-2 text-xs font-semibold text-[#8c6d1f] hover:bg-[#f5eccd]"
          >
            Open AI Copilot
          </Link>
          <Link
            href="/reports"
            className="rounded-lg bg-[#1e4d9b] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163a76]"
          >
            Financial Statements
          </Link>
        </div>
      </div>

      {metrics.whtComplianceGapsCount > 0 ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-5 py-3 text-sm text-amber-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700" />
            <span>
              <strong>{metrics.whtComplianceGapsCount} expense(s)</strong> flagged for WHT / TIN compliance gap. Review under Expenses & WHT before tax filing.
            </span>
          </div>
          <Link
            href="/expenses"
            className="shrink-0 rounded-lg bg-amber-800 px-3 py-1.5 text-xs font-semibold text-white"
          >
            Inspect Risks
          </Link>
        </div>
      ) : null}

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              True Spendable Cash Waterfall
            </h2>
            <p className="text-xs text-slate-500">
              Total Balance Sheet Cash ({formatEtb(metrics.totalCashOnBalanceSheetEtb)}) = Unrestricted Cash ({formatEtb(metrics.cashPositionEtb)}) + Restricted Funds ({formatEtb(metrics.restrictedFundsEtb)})
            </p>
          </div>
          <span className="text-xs text-slate-500">
            Zero double-counting · Uncollected advance invoice AR (ETB {metrics.spendableCashWaterfall.uncollectedAdvanceArExcludedEtb}) excluded
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="rounded-lg bg-slate-50 p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-500">
              Unrestricted Cash
            </p>
            <p className="mt-1 text-lg font-bold text-slate-900">
              {formatEtb(metrics.cashPositionEtb)}
            </p>
            <p className="mt-0.5 text-[10px] text-slate-500">
              Restricted separated: {formatEtb(metrics.restrictedFundsEtb)}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-500">
              - Cash Advances
            </p>
            <p className="mt-1 text-lg font-bold text-amber-700">
              {formatEtb(metrics.unearnedCustomerAdvancesCashBackedEtb)}
            </p>
            <p className="mt-0.5 text-[10px] text-slate-500">
              Total GL unearned: {formatEtb(metrics.unearnedRevenueEtb)}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-500">
              - Tax Liabilities
            </p>
            <p className="mt-1 text-lg font-bold text-amber-700">
              {formatEtb(metrics.taxPayablesEtb)}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-500">
              - {terminology.accruedPayablesLabel}
            </p>
            <p className="mt-1 text-lg font-bold text-amber-700">
              {formatEtb(metrics.accruedPayablesEtb)}
            </p>
          </div>
          <div className="rounded-lg bg-slate-50 p-4">
            <p className="text-[11px] font-semibold uppercase text-slate-500">
              - Committed Bills
            </p>
            <p className="mt-1 text-lg font-bold text-amber-700">
              {formatEtb(metrics.otherCommittedPaymentsEtb)}
            </p>
          </div>
          <div className="rounded-lg border border-[#1e4d9b]/30 bg-[#eef3fb] p-4">
            <p className="text-[11px] font-semibold uppercase text-[#1e4d9b]">
              = True Spendable Cash
            </p>
            <p className="mt-1 text-lg font-bold text-[#1e4d9b]">
              {formatEtb(metrics.trueSpendableCashEtb)}
            </p>
          </div>
        </div>

        <details className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs">
          <summary className="cursor-pointer font-semibold text-[#1e4d9b]">
            Inspect Spendable Cash Formula & Underlying Supporting Records
          </summary>
          <div className="mt-3 space-y-2.5">
            {metrics.spendableCashWaterfall.buckets.map((b) => (
              <div key={b.key} className="rounded-md border border-slate-200 bg-white p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{b.label}</span>
                  <span className="font-mono font-bold text-slate-800">
                    {b.effect === "DEDUCT" ? "-" : b.effect === "SEPARATED" ? "Reserved: " : ""}
                    ETB {b.amountEtb}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">Formula: {b.formula}</p>
                {b.supportingRecords.length > 0 ? (
                  <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                    {b.supportingRecords.slice(0, 5).map((r) => (
                      <li key={r.id} className="flex justify-between gap-2">
                        <span>
                          [{r.entityType}] {r.label} — <span className="text-slate-400">{r.detail}</span>
                        </span>
                        <span className="font-mono font-semibold text-slate-800">
                          ETB {r.amountEtb}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-400">No underlying open records in this bucket.</p>
                )}
              </div>
            ))}
          </div>
        </details>

        <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-4 text-xs text-slate-600 sm:grid-cols-4">
          <div>
            Earned Revenue: <strong className="text-slate-900">{formatEtb(metrics.revenueEarnedEtb)}</strong>
          </div>
          <div>
            Receivables: <strong className="text-slate-900">{formatEtb(metrics.outstandingReceivablesEtb)}</strong>
          </div>
          <div>
            Operating Expenses: <strong className="text-slate-900">{formatEtb(metrics.operatingExpensesEtb)}</strong>
          </div>
          <div>
            Net Profit: <strong className="text-slate-900">{formatEtb(metrics.netProfitEtb)}</strong>
          </div>
        </div>
      </section>

      <CommandInboxClient
        canWrite={canWrite}
        items={inboxItems.map((i) => ({
          id: i.id,
          sourceChannel: i.sourceChannel,
          rawContent: i.rawContent,
          externalRef: i.externalRef,
          direction: i.direction,
          classification: i.classification,
          classificationConfidence: i.classificationConfidence.toString(),
          classificationReason: i.classificationReason,
          counterpartyName: i.counterpartyName,
          amountEtb: i.amountEtb.toString(),
          occurredAt: i.occurredAt.toISOString(),
          whtFlag: i.whtFlag,
          suggestedWht3Etb: i.suggestedWht3Etb.toString(),
          suggestedWht30Etb: i.suggestedWht30Etb.toString(),
          whtComplianceNote: i.whtComplianceNote,
          matchedEntityType: i.matchedEntityType,
          matchedEntityId: i.matchedEntityId,
          matchConfidence: i.matchConfidence?.toString() ?? null,
          matchReasons: i.matchReasons,
          status: i.status,
        }))}
        expenseAccounts={expenseAccounts}
        cashAccounts={cashAccounts.map((ca) => ({ id: ca.id, name: ca.name }))}
        payoutClassificationLabel={terminology.payoutClassificationLabel}
      />

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-[#1e4d9b]" />
            Ethiopian Regulatory Feed ({verifiedSourcesCount} verified official sources)
          </div>
          <Link href="/regulatory" className="text-xs font-semibold text-[#1e4d9b] hover:underline">
            Review & Fetch Live
          </Link>
        </div>
        {alerts.length === 0 ? (
          <p className="text-xs text-slate-500">No new alerts.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {alerts.map((a) => (
              <div key={a.id} className="flex items-start justify-between gap-3 py-2">
                <div>
                  <p className="font-semibold text-slate-900">{a.title}</p>
                  <p className="text-slate-600">{a.summary}</p>
                </div>
                <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                  {a.severity}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {qualityReport ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900">
              Ledger & Data Quality Monitor ({qualityReport.totalFindings} finding
              {qualityReport.totalFindings === 1 ? "" : "s"})
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                qualityReport.overallStatus === "HEALTHY"
                  ? "bg-emerald-50 text-emerald-700"
                  : qualityReport.overallStatus === "CRITICAL"
                    ? "bg-red-50 text-red-700"
                    : "bg-amber-50 text-amber-800"
              }`}
            >
              {qualityReport.overallStatus}
            </span>
          </div>
          {qualityReport.findings.length === 0 ? (
            <p className="text-xs text-slate-500">
              All journals balance, references are present, and no duplicate or stale regulatory issues detected.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {qualityReport.findings.map((f, idx) => (
                <div key={`${f.category}-${idx}`} className="flex items-start justify-between gap-3 py-2">
                  <div>
                    <p className="font-semibold text-slate-900">{f.title}</p>
                    <p className="text-slate-600">{f.detail}</p>
                  </div>
                  <span className="shrink-0 rounded bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                    {f.severity}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
