"use client";

import React, { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Briefcase,
  Users,
  Wallet,
  Receipt,
  BookOpen,
  Scale,
  ShieldCheck,
  Bot,
  FileBarChart2,
  Settings,
  LogOut,
  Building2,
} from "lucide-react";
import type { ActorContext } from "@/modules/identity/permissions";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Executive Overview", icon: LayoutDashboard },
  { href: "/operations", label: "Customers & Delivery", icon: Briefcase },
  { href: "/team", label: "Team & Payouts", icon: Users },
  { href: "/receivables", label: "Invoices & Receivables", icon: Wallet },
  { href: "/expenses", label: "Expenses & Payables", icon: Receipt },
  { href: "/accounting", label: "Accounting & Ledger", icon: BookOpen },
  { href: "/tax", label: "Tax & Compliance", icon: Scale },
  { href: "/regulatory", label: "Regulatory Intelligence", icon: ShieldCheck },
  { href: "/copilot", label: "AI Copilot", icon: Bot },
  { href: "/reports", label: "Financial Reports", icon: FileBarChart2 },
  { href: "/settings", label: "Settings & Access", icon: Settings },
];

interface AppShellProps {
  actor: ActorContext;
  dualDate: { gregorian: string; ethiopian: string };
  organizations: Array<{ id: string; name: string; roleName: string }>;
  children: React.ReactNode;
}

export function AppShell({
  actor,
  dualDate,
  organizations,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [switching, setSwitching] = useState(false);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  }

  async function handleSwitchOrg(organizationId: string) {
    if (organizationId === actor.organizationId) return;
    setSwitching(true);
    try {
      const res = await fetch("/api/organizations/switch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ organizationId }),
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setSwitching(false);
    }
  }

  return (
    <div className="flex min-h-screen bg-slate-50">
      <aside className="flex w-64 shrink-0 flex-col border-r border-slate-200 bg-[#1e4d9b] text-white">
        <div className="border-b border-white/15 px-5 py-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#c9a84c] text-xs font-bold text-[#163a76]">
              {actor.organizationName
                .split(/\s+/)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() ?? "")
                .join("") || "OS"}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold tracking-tight text-white">
                {actor.organizationName}
              </p>
              <p className="text-[11px] font-medium uppercase tracking-wider text-[#f3df9b]">
                Business OS
              </p>
            </div>
          </div>

          <div className="mt-4">
            <label className="mb-1 flex items-center gap-1.5 text-[11px] font-medium text-blue-100">
              <Building2 className="h-3.5 w-3.5" />
              Active Organization
            </label>
            <select
              value={actor.organizationId}
              disabled={switching}
              onChange={(e) => handleSwitchOrg(e.target.value)}
              className="w-full rounded-md border border-white/20 bg-[#163a76] px-2.5 py-1.5 text-xs font-medium text-white outline-none focus:border-[#c9a84c]"
            >
              {organizations.map((org) => (
                <option key={org.id} value={org.id}>
                  {org.name} ({org.roleName})
                </option>
              ))}
            </select>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(item.href + "/");
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active
                    ? "bg-white text-[#1e4d9b] shadow-xs"
                    : "text-blue-100 hover:bg-white/10 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-white/15 px-4 py-4">
          <div className="mb-3">
            <p className="truncate text-xs font-semibold text-white">{actor.fullName}</p>
            <p className="truncate text-[11px] text-blue-200">{actor.email}</p>
            <span className="mt-1 inline-block rounded bg-[#c9a84c]/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#f6e4a8]">
              {actor.roleName}
            </span>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-2 rounded-md border border-white/20 bg-white/5 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-white/15"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-3.5">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
              {actor.organizationName}
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span className="rounded-md bg-[#eef3fb] px-2.5 py-1 font-medium text-[#1e4d9b]">
              EC: {dualDate.ethiopian}
            </span>
            <span className="rounded-md bg-slate-100 px-2.5 py-1 font-medium text-slate-700">
              GC: {dualDate.gregorian}
            </span>
          </div>
        </header>

        <main className="flex-1 p-6">{children}</main>
      </div>
    </div>
  );
}
