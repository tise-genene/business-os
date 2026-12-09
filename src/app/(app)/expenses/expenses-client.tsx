"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  canWrite: boolean;
  expenses: Array<{
    id: string;
    vendorName: string;
    description: string;
    categoryName: string;
    amountEtb: string;
    expenseDate: string;
  }>;
  expenseAccounts: Array<{ id: string; label: string }>;
  cashAccounts: Array<{ id: string; name: string }>;
}

export function ExpensesClient({
  canWrite,
  expenses,
  expenseAccounts,
  cashAccounts,
}: Props) {
  const router = useRouter();
  const [vendorName, setVendorName] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [categoryAccountId, setCategoryAccountId] = useState(
    expenseAccounts[0]?.id ?? "",
  );
  const [cashAccountId, setCashAccountId] = useState(cashAccounts[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function submitExpense(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "recordExpense",
        vendorName,
        description,
        amountEtb: amount,
        categoryAccountId,
        cashAccountId,
        expenseDate: new Date().toISOString().slice(0, 10),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to record expense");
      return;
    }
    setVendorName("");
    setDescription("");
    setAmount("");
    setMessage("Expense recorded and posted to General Ledger.");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Expenses & Payables</h1>
        <p className="mt-1 text-sm text-slate-600">
          Operating expenses posted directly to expense GL accounts and cash accounts.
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

      {canWrite ? (
        <form
          onSubmit={submitExpense}
          className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:grid-cols-6"
        >
          <input
            required
            placeholder="Vendor / Payee"
            value={vendorName}
            onChange={(e) => setVendorName(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            required
            placeholder="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <select
            value={categoryAccountId}
            onChange={(e) => setCategoryAccountId(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
          >
            {expenseAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
          <select
            value={cashAccountId}
            onChange={(e) => setCashAccountId(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
          >
            {cashAccounts.map((ca) => (
              <option key={ca.id} value={ca.id}>
                {ca.name}
              </option>
            ))}
          </select>
          <input
            required
            type="number"
            step="0.01"
            placeholder="Amount ETB"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white">
            Record Expense
          </button>
        </form>
      ) : null}

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-base font-semibold text-slate-900">
          Operating Expenses ({expenses.length})
        </h2>
        {expenses.length === 0 ? (
          <p className="text-sm text-slate-500">No operating expenses recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {expenses.map((ex) => (
              <div key={ex.id} className="flex justify-between py-2.5">
                <div>
                  <p className="font-semibold text-slate-900">
                    {ex.vendorName} — {ex.description}
                  </p>
                  <p className="text-slate-500">
                    {ex.expenseDate} · {ex.categoryName}
                  </p>
                </div>
                <span className="font-semibold text-slate-900">
                  ETB {ex.amountEtb}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
