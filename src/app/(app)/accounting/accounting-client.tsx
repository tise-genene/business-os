"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  canPost: boolean;
  accounts: Array<{
    id: string;
    code: string;
    name: string;
    type: string;
    normalBalance: string;
  }>;
  journals: Array<{
    id: string;
    entryNumber: string;
    entryDate: string;
    description: string;
    sourceType: string;
    status: string;
    lines: Array<{
      id: string;
      accountLabel: string;
      debitEtb: string;
      creditEtb: string;
    }>;
  }>;
}

export function AccountingClient({ canPost, accounts, journals }: Props) {
  const router = useRouter();
  const [debitAccountId, setDebitAccountId] = useState(accounts[0]?.id ?? "");
  const [creditAccountId, setCreditAccountId] = useState(accounts[1]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function submitJournal(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/accounting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "postJournal",
        entryDate: new Date().toISOString().slice(0, 10),
        description,
        sourceType: "MANUAL",
        lines: [
          { accountId: debitAccountId, debitEtb: amount, creditEtb: "0" },
          { accountId: creditAccountId, debitEtb: "0", creditEtb: amount },
        ],
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to post journal entry");
      return;
    }
    setAmount("");
    setDescription("");
    setMessage("Balanced journal entry posted.");
    router.refresh();
  }

  async function reverseEntry(journalEntryId: string) {
    setError(null);
    const res = await fetch("/api/accounting", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "reverseJournal",
        journalEntryId,
        reason: "Manual reversal from Accounting Ledger workspace",
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to reverse journal entry");
      return;
    }
    setMessage("Reversing journal entry posted; original marked REVERSED.");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Accounting & Ledger</h1>
        <p className="mt-1 text-sm text-slate-600">
          Immutable double-entry General Ledger. Corrections require traceable reversing entries.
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

      {canPost ? (
        <form
          onSubmit={submitJournal}
          className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:grid-cols-5"
        >
          <select
            value={debitAccountId}
            onChange={(e) => setDebitAccountId(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                DR: {a.code} {a.name}
              </option>
            ))}
          </select>
          <select
            value={creditAccountId}
            onChange={(e) => setCreditAccountId(e.target.value)}
            className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
          >
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                CR: {a.code} {a.name}
              </option>
            ))}
          </select>
          <input
            required
            type="number"
            step="0.01"
            placeholder="ETB Amount"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            required
            placeholder="Journal memo"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white">
            Post Journal Entry
          </button>
        </form>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Chart of Accounts ({accounts.length})
          </h2>
          <div className="divide-y divide-slate-100 text-xs">
            {accounts.map((a) => (
              <div key={a.id} className="flex justify-between py-2">
                <span>
                  <span className="font-mono font-semibold">{a.code}</span> {a.name}
                </span>
                <span className="text-slate-500">{a.type}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-2 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Posted Journal Entries ({journals.length})
          </h2>
          {journals.length === 0 ? (
            <p className="text-sm text-slate-500">No journal entries posted yet.</p>
          ) : (
            <div className="space-y-3">
              {journals.map((j) => (
                <div
                  key={j.id}
                  className="rounded-lg border border-slate-200 p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-mono font-semibold text-[#1e4d9b]">
                        {j.entryNumber}
                      </span>{" "}
                      · {j.entryDate} · {j.description}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold">
                        {j.status}
                      </span>
                      {canPost && j.status === "POSTED" ? (
                        <button
                          type="button"
                          onClick={() => reverseEntry(j.id)}
                          className="rounded border border-slate-300 px-2 py-0.5 font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Reverse
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                    {j.lines.map((l) => (
                      <div key={l.id} className="flex justify-between text-slate-600">
                        <span>{l.accountLabel}</span>
                        <span className="font-mono">
                          DR {l.debitEtb} | CR {l.creditEtb}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
