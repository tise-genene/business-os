import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Scale,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { formatEtb } from "@/lib/money";
import { getExecutiveMetrics } from "@/modules/finance/service";
import { requireServerActorContext } from "@/modules/identity/cookies";

export default async function DashboardPage() {
  const actor = await requireServerActorContext();

  const [metrics, verifiedSourcesCount, pendingReviewsCount, alerts] =
    await Promise.all([
      getExecutiveMetrics(actor),
      prisma.regulatorySource.count({
        where: { verificationStatus: "VERIFIED", isActive: true },
      }),
      prisma.ingestedAnnouncement.count({
        where: { reviewStatus: "PENDING" },
      }),
      prisma.regulatoryAlert.findMany({
        where: {
          OR: [{ organizationId: null }, { organizationId: actor.organizationId }],
        },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
    ]);

  const financialCards = [
    {
      label: "Cash Position",
      value: formatEtb(metrics.cashPositionEtb),
      note: "Real bank & cash GL balances",
      icon: Wallet,
    },
    {
      label: "Money Collected",
      value: formatEtb(metrics.cashCollectedEtb),
      note: `Unearned / deferred liability: ${formatEtb(metrics.unearnedRevenueEtb)}`,
      icon: Activity,
    },
    {
      label: "Revenue Earned",
      value: formatEtb(metrics.revenueEarnedEtb),
      note: `From ${metrics.completedDeliveriesCount} verified delivery item(s)`,
      icon: BookOpen,
    },
    {
      label: "Accrued Payables",
      value: formatEtb(metrics.accruedPayablesEtb),
      note: `Net assigned margin: ${formatEtb(metrics.companyMarginEtb)}`,
      icon: Users,
    },
    {
      label: "Outstanding Receivables",
      value: formatEtb(metrics.outstandingReceivablesEtb),
      note: "Unpaid issued customer invoices",
      icon: Scale,
    },
    {
      label: "Operating Expenses",
      value: formatEtb(metrics.operatingExpensesEtb),
      note: "Operational & overhead costs",
      icon: Activity,
    },
    {
      label: "Net Profit",
      value: formatEtb(metrics.netProfitEtb),
      note: "Earned revenue minus direct & operating costs",
      icon: TrendingUp,
    },
    {
      label: "Verified Regulatory Sources",
      value: `${verifiedSourcesCount}`,
      note: `${pendingReviewsCount} ingested item(s) awaiting review`,
      icon: ShieldCheck,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Executive Overview</h1>
          <p className="mt-1 text-sm text-slate-600">
            Live financial and operational position for{" "}
            <span className="font-semibold text-slate-800">
              {actor.organizationName}
            </span>
            . Active customers: {metrics.activeCustomersCount} · Active team/contractors:{" "}
            {metrics.activePayeesCount}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/copilot"
            className="rounded-lg border border-[#c9a84c]/60 bg-[#fbf7eb] px-3.5 py-2 text-xs font-semibold text-[#8c6d1f] hover:bg-[#f5eccd]"
          >
            Ask AI Copilot
          </Link>
          <Link
            href="/operations"
            className="rounded-lg border border-[#1e4d9b]/30 bg-[#eef3fb] px-3.5 py-2 text-xs font-semibold text-[#1e4d9b] hover:bg-[#dfe9f8]"
          >
            Record Contract / Delivery
          </Link>
          <Link
            href="/receivables"
            className="rounded-lg bg-[#1e4d9b] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163a76]"
          >
            Record Payment
          </Link>
        </div>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {financialCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {card.label}
                </span>
                <Icon className="h-4 w-4 text-[#1e4d9b]" />
              </div>
              <p className="mt-2 text-xl font-bold text-slate-900">{card.value}</p>
              <p className="mt-1 text-xs text-slate-500">{card.note}</p>
            </div>
          );
        })}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-[#c9a84c]" />
            <h2 className="text-base font-semibold text-slate-900">
              Recent Regulatory & Compliance Feed
            </h2>
          </div>
          <Link
            href="/regulatory"
            className="text-xs font-semibold text-[#1e4d9b] hover:underline"
          >
            Open Review Workspace
          </Link>
        </div>
        {alerts.length === 0 ? (
          <p className="text-sm text-slate-500">
            No regulatory alerts detected yet. Trigger a live source check in the Regulatory Intelligence workspace.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {alerts.map((a) => (
              <div key={a.id} className="flex items-start justify-between gap-4 py-2.5">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{a.title}</p>
                  <p className="text-xs text-slate-600">{a.summary}</p>
                </div>
                <span className="shrink-0 rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                  {a.severity}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
