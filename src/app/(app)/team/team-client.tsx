"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  canWriteOps: boolean;
  canApproveFinance: boolean;
  payees: Array<{
    id: string;
    fullName: string;
    phone: string;
    payeeType: string;
    roleTitle: string;
  }>;
  policies: Array<{
    id: string;
    name: string;
    calculationType: string;
    companySharePercent: string | null;
    payeeSharePercent: string | null;
    fixedPayeeAmountEtb: string | null;
    effectiveFrom: string;
  }>;
  accruals: Array<{
    id: string;
    payeeName: string;
    description: string;
    grossValueEtb: string;
    companyMarginEtb: string;
    payableEtb: string;
    status: string;
  }>;
  cashAccounts: Array<{ id: string; name: string }>;
}

export function TeamClient({
  canWriteOps,
  canApproveFinance,
  payees,
  policies,
  accruals,
  cashAccounts,
}: Props) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [payeeType, setPayeeType] = useState("CONTRACTOR");
  const [roleTitle, setRoleTitle] = useState("");

  const [policyName, setPolicyName] = useState("");
  const [compPct, setCompPct] = useState("30");
  const [payeePct, setPayeePct] = useState("70");
  const [effectiveFrom, setEffectiveFrom] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function addPayee(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/operations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "createPayee",
        fullName: name,
        phone,
        payeeType,
        roleTitle: roleTitle || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to add payee");
      return;
    }
    setName("");
    setPhone("");
    setRoleTitle("");
    setMessage("Team member / contractor added.");
    router.refresh();
  }

  async function addPolicy(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/operations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "createPayoutPolicy",
        name: policyName,
        calculationType: "PERCENTAGE_SPLIT",
        companySharePercent: compPct,
        payeeSharePercent: payeePct,
        effectiveFrom,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to create payout policy");
      return;
    }
    setPolicyName("");
    setMessage("Effective-dated payout policy created.");
    router.refresh();
  }

  async function settleAccrual(accrualId: string) {
    setError(null);
    const cashAccountId = cashAccounts[0]?.id;
    if (!cashAccountId) {
      setError("No cash account available.");
      return;
    }
    const res = await fetch("/api/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "payAccrual",
        accrualId,
        cashAccountId,
        whtWithheldEtb: "0",
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to process payout");
      return;
    }
    setMessage("Payout recorded and posted to General Ledger.");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Team, Contractors & Payouts
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Employees, independent contractors, sales agents, effective-dated payout policies, and accrued payables.
        </p>
      </div>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
        </div>
      ) : null}
      {message ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
          {message}
        </div>
      ) : null}

      {canWriteOps ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form
            onSubmit={addPayee}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <h2 className="text-sm font-semibold text-slate-900">
              Add Employee / Contractor / Agent
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                placeholder="Full name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                placeholder="Role / Title (e.g. Consultant)"
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                placeholder="Phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <select
                value={payeeType}
                onChange={(e) => setPayeeType(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
              >
                <option value="CONTRACTOR">Independent Contractor</option>
                <option value="EMPLOYEE">Salaried Employee</option>
                <option value="AGENT">Sales / Commission Agent</option>
              </select>
            </div>
            <button className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white">
              Add Payee
            </button>
          </form>

          <form
            onSubmit={addPolicy}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <h2 className="text-sm font-semibold text-slate-900">
              Create Effective-Dated Payout / Commission Policy
            </h2>
            <input
              required
              placeholder="Policy name (e.g. Sales Commission 15/85)"
              value={policyName}
              onChange={(e) => setPolicyName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                required
                type="number"
                value={compPct}
                onChange={(e) => setCompPct(e.target.value)}
                placeholder="Company %"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                required
                type="number"
                value={payeePct}
                onChange={(e) => setPayeePct(e.target.value)}
                placeholder="Payee %"
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                required
                type="date"
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
              />
            </div>
            <button className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white">
              Save Payout Policy
            </button>
          </form>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Team & Contractors ({payees.length}) · Policies ({policies.length})
          </h2>
          {payees.length === 0 ? (
            <p className="text-sm text-slate-500">No employees or contractors added yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {payees.map((p) => (
                <div key={p.id} className="flex justify-between py-2">
                  <span className="font-semibold text-slate-900">
                    {p.fullName} {p.roleTitle ? `· ${p.roleTitle}` : ""}
                  </span>
                  <span className="text-slate-500">
                    {p.payeeType} · {p.phone}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Accrued Payables ({accruals.length})
          </h2>
          {accruals.length === 0 ? (
            <p className="text-sm text-slate-500">
              No payee accruals recorded yet.
            </p>
          ) : (
            <div className="space-y-2">
              {accruals.map((a) => (
                <div
                  key={a.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {a.payeeName} · {a.description}
                    </p>
                    <p className="text-slate-500">
                      Gross: ETB {a.grossValueEtb} · Payable: ETB {a.payableEtb} · Status: {a.status}
                    </p>
                  </div>
                  {canApproveFinance && a.status !== "PAID" ? (
                    <button
                      type="button"
                      onClick={() => settleAccrual(a.id)}
                      className="rounded bg-[#1e4d9b] px-2.5 py-1 font-semibold text-white"
                    >
                      Mark Paid
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
