"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

interface MemberRow {
  id: string;
  userId: string;
  fullName: string;
  email: string;
  roleId: string;
  roleName: string;
  status: string;
}

interface RoleOption {
  id: string;
  key: string;
  name: string;
}

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  actorName: string;
  createdAt: string;
}

export function SettingsClient({
  canUpdateOrg,
  canManageMembers,
  canManageRoles,
  canReadAudit,
  organization,
  members,
  roles,
  auditEvents,
}: {
  canUpdateOrg: boolean;
  canManageMembers: boolean;
  canManageRoles: boolean;
  canReadAudit: boolean;
  organization: {
    id: string;
    name: string;
    slug: string;
    industry: string;
    legalEntityType: string;
    isWithholdingAgent: boolean;
    legalName: string;
    tinNumber: string;
    taxpayerCategory: string;
  };
  members: MemberRow[];
  roles: RoleOption[];
  auditEvents: AuditRow[];
}) {
  const router = useRouter();
  const [orgName, setOrgName] = useState(organization.name);
  const [industry, setIndustry] = useState(organization.industry);
  const [legalEntityType, setLegalEntityType] = useState(organization.legalEntityType);
  const [isWithholdingAgent, setIsWithholdingAgent] = useState(
    organization.isWithholdingAgent,
  );
  const [legalName, setLegalName] = useState(organization.legalName);
  const [tinNumber, setTinNumber] = useState(organization.tinNumber);
  const [taxpayerCategory, setTaxpayerCategory] = useState(
    organization.taxpayerCategory,
  );
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRoleId, setInviteRoleId] = useState(roles[0]?.id ?? "");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleUpdateOrg(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const res = await fetch("/api/organizations/current", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: orgName,
        industry,
        legalEntityType,
        isWithholdingAgent,
        legalName: legalName || null,
        tinNumber: tinNumber || null,
        taxpayerCategory,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to update organization");
      return;
    }
    setMessage("Organization settings saved.");
    router.refresh();
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const res = await fetch("/api/organizations/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: inviteEmail, roleId: inviteRoleId }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to add member");
      return;
    }
    setInviteEmail("");
    setMessage("Member added to organization.");
    router.refresh();
  }

  async function handleRoleChange(membershipId: string, roleId: string) {
    setError(null);
    setMessage(null);
    const res = await fetch("/api/organizations/members", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ membershipId, roleId }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to assign role");
      return;
    }
    setMessage("Role updated and recorded in audit log.");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Settings & Access Control
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Organization profile, role-based access control, and immutable audit trail.
          </p>
        </div>
        <Link
          href="/onboarding"
          className="rounded-lg border border-[#1e4d9b]/30 bg-[#eef3fb] px-3.5 py-2 text-xs font-semibold text-[#1e4d9b] hover:bg-[#dfe9f8]"
        >
          + Create Another Organization
        </Link>
      </div>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      ) : null}
      {message ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {message}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <form
          onSubmit={handleUpdateOrg}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <h2 className="text-base font-semibold text-slate-900">
            Organization Profile
          </h2>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Display Name
            </label>
            <input
              type="text"
              disabled={!canUpdateOrg}
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Industry / Business Model
            </label>
            <select
              disabled={!canUpdateOrg}
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            >
              <option value="GENERAL_SERVICES">General Services</option>
              <option value="CONSULTING_AGENCY">Consulting & Agency</option>
              <option value="TRADING_RETAIL">Trading & Retail</option>
              <option value="TECHNOLOGY_SAAS">Technology & Software</option>
              <option value="EDUCATION_SERVICES">Education Services</option>
              <option value="HEALTHCARE">Healthcare</option>
              <option value="MANUFACTURING">Manufacturing</option>
              <option value="OTHER">Other</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Legal Name
            </label>
            <input
              type="text"
              disabled={!canUpdateOrg}
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                TIN Number
              </label>
              <input
                type="text"
                disabled={!canUpdateOrg}
                value={tinNumber}
                onChange={(e) => setTinNumber(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Taxpayer Category
              </label>
              <select
                disabled={!canUpdateOrg}
                value={taxpayerCategory}
                onChange={(e) => setTaxpayerCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              >
                <option value="UNSPECIFIED">Unspecified</option>
                <option value="VAT_REGISTERED">VAT Registered</option>
                <option value="TOT_APPLICABLE">TOT Applicable</option>
                <option value="EXEMPT">Exempt</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Legal Entity Type
              </label>
              <select
                disabled={!canUpdateOrg}
                value={legalEntityType}
                onChange={(e) => setLegalEntityType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm disabled:bg-slate-50"
              >
                <option value="PLC">PLC (Private Limited Company)</option>
                <option value="SC">Share Company (SC)</option>
                <option value="SOLE_PROPRIETOR">Sole Proprietor</option>
                <option value="PARTNERSHIP">Partnership</option>
                <option value="NGO">NGO / Non-Profit</option>
                <option value="GOVERNMENT">Government Body</option>
              </select>
            </div>
            <label className="mt-6 flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                disabled={!canUpdateOrg}
                checked={isWithholdingAgent}
                onChange={(e) => setIsWithholdingAgent(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Designated Statutory Withholding Agent
            </label>
          </div>
          {canUpdateOrg ? (
            <button
              type="submit"
              className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163a76]"
            >
              Save Organization Profile
            </button>
          ) : null}
        </form>

        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="text-base font-semibold text-slate-900">
            Team Members & Role Assignment ({members.length})
          </h2>
          <div className="divide-y divide-slate-100">
            {members.map((m) => (
              <div
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
              >
                <div>
                  <p className="font-semibold text-slate-900">{m.fullName}</p>
                  <p className="text-xs text-slate-500">{m.email}</p>
                </div>
                <select
                  disabled={!canManageRoles}
                  value={m.roleId}
                  onChange={(e) => handleRoleChange(m.id, e.target.value)}
                  className="rounded-md border border-slate-300 px-2.5 py-1 text-xs font-medium disabled:bg-slate-50"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {canManageMembers ? (
            <form onSubmit={handleAddMember} className="border-t border-slate-200 pt-4">
              <p className="mb-2 text-xs font-semibold text-slate-700">
                Add Registered User to Organization
              </p>
              <div className="flex flex-wrap gap-2">
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="user@eaglepathway.et"
                  className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                />
                <select
                  value={inviteRoleId}
                  onChange={(e) => setInviteRoleId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="rounded-lg bg-[#1e4d9b] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#163a76]"
                >
                  Add Member
                </button>
              </div>
            </form>
          ) : null}
        </div>
      </div>

      {canReadAudit ? (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Recent Audit Trail (Append-Only)
          </h2>
          {auditEvents.length === 0 ? (
            <p className="text-sm text-slate-500">No audit events recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 uppercase text-slate-500">
                    <th className="py-2 pr-4">Timestamp (UTC)</th>
                    <th className="py-2 pr-4">Action</th>
                    <th className="py-2 pr-4">Entity</th>
                    <th className="py-2">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditEvents.map((ev) => (
                    <tr key={ev.id}>
                      <td className="py-2 pr-4 font-mono text-slate-500">
                        {ev.createdAt.replace("T", " ").slice(0, 19)}
                      </td>
                      <td className="py-2 pr-4 font-semibold text-[#1e4d9b]">
                        {ev.action}
                      </td>
                      <td className="py-2 pr-4 text-slate-700">
                        {ev.entityType} ({ev.entityId.slice(0, 10)}...)
                      </td>
                      <td className="py-2 text-slate-600">{ev.actorName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
