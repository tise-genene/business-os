"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorBanner } from "@/components/error-banner";
import { apiRequest } from "@/lib/api-client";
import type { NormalizedUiError } from "@/lib/error-mapper";

interface Props {
  canWrite: boolean;
  canWriteFinance: boolean;
  terminology: {
    customersLabel: string;
    payeesLabel: string;
    deliveryLabel: string;
  };
  retailEnabled: boolean;
  retailStock: Array<{
    catalogItemId: string;
    sku: string;
    name: string;
    unitLabel: string;
    sellingPriceEtb: string;
    onHandQty: string;
    avgUnitCostEtb: string;
    inventoryValueEtb: string;
  }>;
  catalogItems: Array<{
    id: string;
    sku: string;
    name: string;
    itemType: string;
    unitLabel: string;
    unitPriceEtb: string;
  }>;
  cashAccounts: Array<{ id: string; name: string }>;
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
  canWriteFinance,
  terminology,
  retailEnabled,
  retailStock,
  catalogItems,
  cashAccounts,
  customers,
  payees,
  policies,
  contracts,
  deliveries,
}: Props) {
  const router = useRouter();
  const [error, setError] = useState<NormalizedUiError | string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const [sku, setSku] = useState("");
  const [itemName, setItemName] = useState("");
  const [itemType, setItemType] = useState<"SERVICE" | "GOODS" | "SUBSCRIPTION">(
    retailEnabled ? "GOODS" : "SERVICE",
  );
  const [itemUnit, setItemUnit] = useState(retailEnabled ? "Piece" : "Unit");
  const [itemPrice, setItemPrice] = useState("1000");

  const [invItemId, setInvItemId] = useState(
    retailStock[0]?.catalogItemId ??
      catalogItems.find((i) => i.itemType === "GOODS")?.id ??
      "",
  );
  const [invMoveType, setInvMoveType] = useState<"PURCHASE_RECEIPT" | "SALE_ISSUE">(
    "PURCHASE_RECEIPT",
  );
  const [invQty, setInvQty] = useState("10");
  const [invUnitCost, setInvUnitCost] = useState("500");
  const [invCashId, setInvCashId] = useState(cashAccounts[0]?.id ?? "");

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
    const result = await apiRequest("/api/operations", {
      method: "POST",
      body: JSON.stringify({ action, ...payload }),
      fallbackError: "Could not save operation.",
    });
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    setMessage(successMsg);
    router.refresh();
    return true;
  }

  async function handleCreateCatalogItem(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const result = await apiRequest("/api/catalog", {
      method: "POST",
      body: JSON.stringify({
        sku,
        name: itemName,
        itemType,
        defaultSupplyType: itemType === "GOODS" ? "GOODS" : "SERVICES",
        unitLabel: itemUnit,
        unitPriceEtb: itemPrice,
      }),
      fallbackError: "Could not create catalog item.",
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSku("");
    setItemName("");
    setMessage("Catalog item saved.");
    router.refresh();
  }

  async function handleInventoryMove(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const result = await apiRequest("/api/extensions", {
      method: "POST",
      body: JSON.stringify({
        action: "recordInventoryMovement",
        catalogItemId: invItemId,
        movementType: invMoveType,
        quantity: invQty,
        unitCostEtb: invMoveType === "PURCHASE_RECEIPT" ? invUnitCost : undefined,
        cashAccountId: invMoveType === "PURCHASE_RECEIPT" && invCashId ? invCashId : null,
      }),
      fallbackError: "Could not record stock movement.",
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMessage("Inventory movement recorded and posted to Core General Ledger.");
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          {terminology.customersLabel} &amp; {terminology.deliveryLabel}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage your universal catalog, customer accounts, delivery/fulfillment records, and enabled industry modules.
        </p>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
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

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-base font-semibold text-slate-900">
          Universal Products &amp; Services Catalog ({catalogItems.length})
        </h2>
        {canWrite ? (
          <form
            onSubmit={handleCreateCatalogItem}
            className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-6"
          >
            <input
              required
              placeholder="SKU (e.g. SKU-101)"
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              className="rounded border border-slate-300 px-2.5 py-1.5 text-xs"
            />
            <input
              required
              placeholder="Item / Service Name"
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              className="rounded border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-2"
            />
            <select
              value={itemType}
              onChange={(e) => setItemType(e.target.value as typeof itemType)}
              className="rounded border border-slate-300 px-2 py-1.5 text-xs"
            >
              <option value="GOODS">Physical Goods</option>
              <option value="SERVICE">Service</option>
              <option value="SUBSCRIPTION">Subscription</option>
            </select>
            <div className="flex gap-1.5">
              <input
                required
                placeholder="Unit"
                value={itemUnit}
                onChange={(e) => setItemUnit(e.target.value)}
                className="w-20 rounded border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                required
                type="number"
                step="0.01"
                placeholder="Price ETB"
                value={itemPrice}
                onChange={(e) => setItemPrice(e.target.value)}
                className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1.5 text-xs"
              />
            </div>
            <button className="rounded bg-[#1e4d9b] px-3 py-1.5 text-xs font-semibold text-white">
              Add Catalog Item
            </button>
          </form>
        ) : null}
        {catalogItems.length === 0 ? (
          <p className="text-sm text-slate-500">No catalog products or services defined yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {catalogItems.map((it) => (
              <div key={it.id} className="flex justify-between py-2">
                <span>
                  <strong className="font-mono">{it.sku}</strong> — {it.name} ({it.itemType})
                </span>
                <span className="font-semibold">
                  ETB {it.unitPriceEtb} / {it.unitLabel}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {retailEnabled ? (
        <section className="rounded-xl border border-indigo-200 bg-white p-5 shadow-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Retail &amp; Inventory Stock Ledger ({retailStock.length} Goods SKUs)
              </h2>
              <p className="text-xs text-slate-500">
                Extension <span className="font-mono">ext.retail_inventory</span> · Posts balanced Inventory Asset (1200) and COGS (5015) entries to Core GL.
              </p>
            </div>
          </div>

          {canWriteFinance && retailStock.length > 0 ? (
            <form
              onSubmit={handleInventoryMove}
              className="mb-4 grid grid-cols-1 gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-6"
            >
              <select
                value={invItemId || retailStock[0]?.catalogItemId || ""}
                onChange={(e) => setInvItemId(e.target.value)}
                className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs sm:col-span-2"
              >
                {retailStock.map((s) => (
                  <option key={s.catalogItemId} value={s.catalogItemId}>
                    {s.sku} — {s.name} (On Hand: {s.onHandQty})
                  </option>
                ))}
              </select>
              <select
                value={invMoveType}
                onChange={(e) => setInvMoveType(e.target.value as typeof invMoveType)}
                className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
              >
                <option value="PURCHASE_RECEIPT">Stock In (Purchase Receipt)</option>
                <option value="SALE_ISSUE">Stock Out (Sale COGS Issue)</option>
              </select>
              <input
                required
                type="number"
                step="0.01"
                placeholder="Qty"
                value={invQty}
                onChange={(e) => setInvQty(e.target.value)}
                className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
              />
              {invMoveType === "PURCHASE_RECEIPT" ? (
                <input
                  required
                  type="number"
                  step="0.01"
                  placeholder="Unit Cost ETB"
                  value={invUnitCost}
                  onChange={(e) => setInvUnitCost(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                />
              ) : (
                <div className="flex items-center px-2 text-[11px] text-slate-500">
                  Uses avg unit cost
                </div>
              )}
              {invMoveType === "PURCHASE_RECEIPT" ? (
                <div className="flex gap-1.5">
                  <select
                    value={invCashId}
                    onChange={(e) => setInvCashId(e.target.value)}
                    className="min-w-0 flex-1 rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
                  >
                    <option value="">Credit Payable</option>
                    {cashAccounts.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <button className="rounded bg-[#1e4d9b] px-3 py-1.5 text-xs font-semibold text-white">
                    Post
                  </button>
                </div>
              ) : (
                <button className="rounded bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white">
                  Issue Stock &amp; COGS
                </button>
              )}
            </form>
          ) : null}

          {retailStock.length === 0 ? (
            <p className="text-xs text-slate-500">
              Add a &quot;Physical Goods&quot; item to your catalog above to start tracking stock &amp; COGS.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {retailStock.map((s) => (
                <div key={s.catalogItemId} className="flex flex-wrap justify-between gap-2 py-2">
                  <div>
                    <p className="font-semibold text-slate-900">
                      {s.sku} — {s.name}
                    </p>
                    <p className="text-slate-500">
                      On Hand: {s.onHandQty} {s.unitLabel} · Avg Cost: ETB {s.avgUnitCostEtb}
                    </p>
                  </div>
                  <div className="text-right font-semibold text-slate-900">
                    Inventory Value: ETB {s.inventoryValueEtb}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : null}
    </div>
  );
}
