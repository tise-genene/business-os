"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  canWrite: boolean;
  customers: Array<{ id: string; name: string; customerType: string; phone: string }>;
  payees: Array<{ id: string; fullName: string; payeeType: string }>;
  policies: Array<{ id: string; name: string }>;
  contracts: Array<{
    id: string;
    customerName: string;
    payeeName: string | null;
    title: string;
    unitLabel: string;
    unitPriceEtb: string;
    billingModel: string;
  }>;
  deliveries: Array<{
    id: string;
    customerName: string;
    payeeName: string | null;
    title: string;
    unitLabel: string;
    quantity: string;
    status: string;
    companyMarginEtb: string | null;
    payableEtb: string | null;
  }>;
}

export function OperationsClient({
  canWrite,
  customers,
  payees,
  policies,
  contracts,
  deliveries,
}: Props) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [cName, setCName] = useState("");
  const [cType, setCType] = useState("BUSINESS");
  const [cPhone, setCPhone] = useState("");
  const [cTin, setCTin] = useState("");

  const [conCustomerId, setConCustomerId] = useState(customers[0]?.id ?? "");
  const [conPayeeId, setConPayeeId] = useState("");
  const [conPolicyId, setConPolicyId] = useState("");
  const [conTitle, setConTitle] = useState("");
  const [conUnitLabel, setConUnitLabel] = useState("Milestone");
  const [conPrice, setConPrice] = useState("5000");
  const [conBilling, setConBilling] = useState("PREPAID_DEFERRED");

  const [delContractId, setDelContractId] = useState(contracts[0]?.id ?? "");
  const [delQty, setDelQty] = useState("1");

  async function callOps(
    action: string,
    payload: Record<string, unknown>,
    successMsg: string,
  ) {
    setError(null);
    setMessage(null);
    const res = await fetch("/api/operations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...payload }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Operation failed");
      return false;
    }
    setMessage(successMsg);
    router.refresh();
    return true;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Customers, Contracts & Delivery
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage customers, sales/service contracts, and delivery milestones that recognize earned revenue and optional contractor payouts.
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
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await callOps(
                  "createCustomer",
                  {
                    name: cName,
                    customerType: cType,
                    phone: cPhone,
                    tinNumber: cTin || null,
                  },
                  "Customer added.",
                )
              ) {
                setCName("");
                setCPhone("");
                setCTin("");
              }
            }}
            className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <h2 className="text-sm font-semibold text-slate-900">Add Customer / Client</h2>
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                placeholder="Customer / Company name"
                value={cName}
                onChange={(e) => setCName(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <select
                value={cType}
                onChange={(e) => setCType(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
              >
                <option value="BUSINESS">Business (B2B)</option>
                <option value="INDIVIDUAL">Individual (B2C)</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                placeholder="Phone (+251...)"
                value={cPhone}
                onChange={(e) => setCPhone(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <input
                placeholder="Customer TIN (optional)"
                value={cTin}
                onChange={(e) => setCTin(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <button className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white">
              Add Customer
            </button>
          </form>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await callOps(
                  "createContract",
                  {
                    customerId: conCustomerId,
                    payeeId: conPayeeId || null,
                    payoutPolicyId: conPolicyId || null,
                    title: conTitle,
                    unitLabel: conUnitLabel,
                    unitPriceEtb: conPrice,
                    billingModel: conBilling,
                    effectiveFrom: new Date().toISOString().slice(0, 10),
                  },
                  "Contract created.",
                )
              ) {
                setConTitle("");
              }
            }}
            className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <h2 className="text-sm font-semibold text-slate-900">
              Create Revenue Contract / Order
            </h2>
            <div className="grid grid-cols-2 gap-2">
              <select
                required
                value={conCustomerId}
                onChange={(e) => setConCustomerId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="">Select customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="Contract / Service title"
                value={conTitle}
                onChange={(e) => setConTitle(e.target.value)}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <input
                required
                placeholder="Unit (Hour/Item)"
                value={conUnitLabel}
                onChange={(e) => setConUnitLabel(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                required
                type="number"
                step="0.01"
                value={conPrice}
                onChange={(e) => setConPrice(e.target.value)}
                placeholder="ETB / unit"
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <select
                value={conBilling}
                onChange={(e) => setConBilling(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="PREPAID_DEFERRED">Prepaid / Deferred</option>
                <option value="ON_DELIVERY">Bill on Delivery</option>
                <option value="MILESTONE_RETAINER">Milestone / Retainer</option>
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={conPayeeId}
                onChange={(e) => setConPayeeId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="">No assigned contractor/agent</option>
                {payees.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName} ({p.payeeType})
                  </option>
                ))}
              </select>
              <select
                value={conPolicyId}
                onChange={(e) => setConPolicyId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="">No payout split policy</option>
                {policies.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <button className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white">
              Create Contract
            </button>
          </form>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Customers ({customers.length}) · Active Contracts ({contracts.length})
          </h2>
          {customers.length === 0 ? (
            <p className="text-sm text-slate-500">No customers registered yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-sm">
              {customers.map((c) => (
                <div key={c.id} className="flex justify-between py-2">
                  <span className="font-medium text-slate-900">{c.name}</span>
                  <span className="text-xs text-slate-500">
                    {c.customerType} · {c.phone}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              Deliveries & Fulfillment ({deliveries.length})
            </h2>
            {canWrite && contracts.length > 0 ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await callOps(
                    "scheduleDelivery",
                    {
                      contractId: delContractId || contracts[0]?.id,
                      scheduledDate: new Date().toISOString(),
                      quantity: delQty,
                    },
                    "Delivery item scheduled.",
                  );
                }}
                className="flex gap-2"
              >
                <select
                  value={delContractId || contracts[0]?.id || ""}
                  onChange={(e) => setDelContractId(e.target.value)}
                  className="rounded border border-slate-300 px-2 py-1 text-xs"
                >
                  {contracts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.customerName} — {c.title}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={delQty}
                  onChange={(e) => setDelQty(e.target.value)}
                  className="w-16 rounded border border-slate-300 px-2 py-1 text-xs"
                />
                <button className="rounded bg-[#1e4d9b] px-2.5 py-1 text-xs font-semibold text-white">
                  Add Delivery
                </button>
              </form>
            ) : null}
          </div>
          {deliveries.length === 0 ? (
            <p className="text-sm text-slate-500">No deliveries scheduled yet.</p>
          ) : (
            <div className="space-y-2">
              {deliveries.map((d) => (
                <div
                  key={d.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {d.customerName} · {d.title} ({d.quantity} {d.unitLabel})
                    </p>
                    <p className="text-slate-500">
                      Status: {d.status}
                      {d.payeeName ? ` · Assigned: ${d.payeeName}` : ""}
                      {d.payableEtb ? ` · Payee Payable: ETB ${d.payableEtb}` : ""}
                    </p>
                  </div>
                  {canWrite && d.status === "SCHEDULED" ? (
                    <button
                      type="button"
                      onClick={() =>
                        callOps(
                          "completeDelivery",
                          { deliveryId: d.id, delivered: true },
                          "Delivery verified & recognized in General Ledger.",
                        )
                      }
                      className="rounded bg-emerald-700 px-2.5 py-1 font-semibold text-white hover:bg-emerald-800"
                    >
                      Verify & Complete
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
