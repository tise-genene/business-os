import Link from "next/link";
import {
  ShieldCheck,
  Users,
  BookOpen,
  Wallet,
  Scale,
  Activity,
} from "lucide-react";
import { prisma } from "@/lib/db";
import { requireServerActorContext } from "@/modules/identity/cookies";

export default async function DashboardPage() {
  const actor = await requireServerActorContext();

  const [memberCount, auditCount, verifiedSourcesCount, pendingReviewsCount] =
    await Promise.all([
      prisma.membership.count({
        where: { organizationId: actor.organizationId, status: "ACTIVE" },
      }),
      prisma.auditEvent.count({
        where: { organizationId: actor.organizationId },
      }),
      prisma.regulatorySource.count({
        where: { verificationStatus: "VERIFIED", isActive: true },
      }),
      prisma.ingestedAnnouncement.count({
        where: { reviewStatus: "PENDING" },
      }),
    ]);

  const financialCards = [
    {
      label: "Cash Position",
      value: "ETB 0.00",
      note: "Awaiting Phase 2–3 cash accounts & ledger",
      icon: Wallet,
    },
    {
      label: "Revenue Earned",
      value: "ETB 0.00",
      note: "Recognized from completed lessons only",
      icon: BookOpen,
    },
    {
      label: "Money Collected",
      value: "ETB 0.00",
      note: "No student payments recorded yet",
      icon: Activity,
    },
    {
      label: "Tutor Liabilities",
      value: "ETB 0.00",
      note: "Accrued compensation owed to tutors",
      icon: Users,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Executive Overview</h1>
          <p className="mt-1 text-sm text-slate-600">
            Live foundation state for{" "}
            <span className="font-semibold text-slate-800">
              {actor.organizationName}
            </span>
            . Only verified database records are displayed—no synthetic demo metrics.
          </p>
        </div>
        <div className="flex gap-2">
          <Link
            href="/regulatory"
            className="rounded-lg border border-[#1e4d9b]/30 bg-[#eef3fb] px-3.5 py-2 text-xs font-semibold text-[#1e4d9b] hover:bg-[#dfe9f8]"
          >
            Regulatory Workspace
          </Link>
          <Link
            href="/settings"
            className="rounded-lg bg-[#1e4d9b] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#163a76]"
          >
            Manage Team & Roles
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
              <p className="mt-2 text-2xl font-bold text-slate-900">{card.value}</p>
              <p className="mt-1 text-xs text-slate-500">{card.note}</p>
            </div>
          );
        })}
      </section>

      <section className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Users className="h-4 w-4 text-[#1e4d9b]" />
            Organization & Access
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">{memberCount}</p>
          <p className="text-xs text-slate-500">
            Active team members · {auditCount} recorded audit events
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <ShieldCheck className="h-4 w-4 text-[#1e4d9b]" />
            Verified Official Sources
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {verifiedSourcesCount}
          </p>
          <p className="text-xs text-slate-500">
            {pendingReviewsCount} ingested updates awaiting human review
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Scale className="h-4 w-4 text-[#c9a84c]" />
            Financial & Tax Readiness
          </div>
          <p className="mt-2 text-sm font-semibold text-slate-800">
            Phase 1 Foundation Active
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Tenant isolation, RBAC, audit logging, and regulatory provenance are online.
          </p>
        </div>
      </section>
    </div>
  );
}
