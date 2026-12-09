"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  canWrite: boolean;
  customers: Array<{ id: string; name: string }>;
  cashAccounts: Array<{ id: string; name: string }>;
  invoices: Array<{
    id: string;
    invoiceNumber: string;
    customerName: string;
    totalEtb: string;
    outstandingEtb: string;
    status: string;
  }>;
  payments: Array<{
    id: string;
    customerName: string;
    amountEtb: string;
    paymentMethod: string;
    receivedAt: string;
    isAdvance: boolean;
    idempotencyKey: string;
  }>;
}

export function ReceivablesClient({
  canWrite,
  customers,
  cashAccounts,
  invoices,
  payments,
}: Props) {
  const router = useRouter();
  const [customerId, setCustomerId] = useState(customers[0]?.id ?? "");
  const [cashAccountId, setCashAccountId] = useState(cashAccounts[0]?.id ?? "");
  const [invoiceId, setInvoiceId] = useState("");
  const [amount, setAmount] = useState("20000");
  const [method, setMethod] = useState("BANK_TRANSFER");

  const [invCustomerId, setInvCustomerId] = useState(customers[0]?.id ?? "");
  const [invDesc, setInvDesc] = useState("Service Retainer / Package");
  const [invTotal, setInvTotal] = useState("10000");

  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submitInvoice(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const today = new Date().toISOString().slice(0, 10);
    const res = await fetch("/api/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "issueInvoice",
        customerId: invCustomerId,
        issueDate: today,
        dueDate: today,
        description: invDesc,
        subtotalEtb: invTotal,
        taxEtb: "0",
        isAdvanceBilling: true,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to issue invoice");
      return;
    }
    setMessage("Invoice issued and posted to AR / Unearned Revenue.");
    router.refresh();
  }

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const res = await fetch("/api/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "recordPayment",
        idempotencyKey: `ui-pay-${Date.now()}`,
        customerId,
        cashAccountId,
        invoiceId: invoiceId || null,
        amountEtb: amount,
        receivedAt: new Date().toISOString(),
        paymentMethod: method,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to record payment");
      return;
    }
    setMessage(
      invoiceId
        ? "Payment recorded against invoice (DR Cash / CR Accounts Receivable)."
        : "Advance deposit recorded (DR Cash / CR Unearned Revenue Liability — not immediate revenue).",
    );
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Invoices & Receivables
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Every payment uses an idempotency key and distinguishes unearned advance deposits from earned operating revenue.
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
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <form
            onSubmit={submitInvoice}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <h2 className="text-sm font-semibold text-slate-900">Issue Customer Invoice</h2>
            <select
              required
              value={invCustomerId}
              onChange={(e) => setInvCustomerId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            >
              <option value="">Select customer</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                value={invDesc}
                onChange={(e) => setInvDesc(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                required
                type="number"
                step="0.01"
                value={invTotal}
                onChange={(e) => setInvTotal(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <button className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white">
              Issue Invoice
            </button>
          </form>

          <form
            onSubmit={submitPayment}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <h2 className="text-sm font-semibold text-slate-900">Record ETB Payment</h2>
            <div className="grid grid-cols-2 gap-2">
              <select
                required
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
              >
                <option value="">Select customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                required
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
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                required
                type="number"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
              >
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="TELEBIRR">Telebirr</option>
                <option value="CBE_BIRR">CBE Birr</option>
                <option value="CASH">Cash</option>
              </select>
              <select
                value={invoiceId}
                onChange={(e) => setInvoiceId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
              >
                <option value="">Advance Deposit (No Invoice)</option>
                {invoices
                  .filter((i) => i.status !== "PAID" && i.status !== "VOID")
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.invoiceNumber} (Due {i.outstandingEtb})
                    </option>
                  ))}
              </select>
            </div>
            <button className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white">
              Record Payment
            </button>
          </form>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Customer Invoices ({invoices.length})
          </h2>
          {invoices.length === 0 ? (
            <p className="text-sm text-slate-500">No invoices issued yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {invoices.map((inv) => (
                <div key={inv.id} className="flex justify-between py-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {inv.invoiceNumber} · {inv.customerName}
                    </p>
                    <p className="text-slate-500">Status: {inv.status}</p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold">ETB {inv.totalEtb}</p>
                    <p className="text-slate-500">Due: ETB {inv.outstandingEtb}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Recorded Payments ({payments.length})
          </h2>
          {payments.length === 0 ? (
            <p className="text-sm text-slate-500">No payments recorded yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {payments.map((p) => (
                <div key={p.id} className="flex justify-between py-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {p.customerName} · {p.paymentMethod}
                    </p>
                    <p className="text-slate-500">
                      {p.receivedAt} · {p.isAdvance ? "Unearned Advance" : "Invoice Settlement"}
                    </p>
                  </div>
                  <span className="font-semibold text-emerald-700">
                    ETB {p.amountEtb}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
