"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";

interface WhtPreview {
  eligible: boolean;
  reason: string;
  ruleId: string | null;
  ruleCode: string | null;
  documentIdentifier: string | null;
  articleNumber: string | null;
  ratePercent: string;
  whtAmountEtb: string;
  requiresProfessionalReview: boolean;
  boundaryWarnings: string[];
}

interface Props {
  canWrite: boolean;
  expenses: Array<{
    id: string;
    vendorName: string;
    description: string;
    categoryName: string;
    amountEtb: string;
    whtRatePercent: string;
    whtWithheldEtb: string;
    netPaidEtb: string;
    whtComplianceStatus: string;
    supplierTin: string | null;
    supplierStatus: string;
    supplyType: string;
    status: string;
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
  const [supplierTin, setSupplierTin] = useState("");
  const [supplyType, setSupplyType] = useState<"SERVICES" | "GOODS" | "EXEMPT_NON_WHT">(
    "SERVICES",
  );
  const [supplierStatus, setSupplierStatus] = useState<
    "TIN_AND_LICENSE" | "NO_TIN_OR_LICENSE" | "EXEMPT_MICRO_OR_GOV" | "UNKNOWN"
  >("TIN_AND_LICENSE");
  const [expenseStatus, setExpenseStatus] = useState<"PAID" | "COMMITTED">("PAID");
  const [expenseDate, setExpenseDate] = useState(
    () => new Date().toISOString().slice(0, 10),
  );
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [whtAction, setWhtAction] = useState<"APPLY_RULE" | "PAID_GROSS_GAP">("APPLY_RULE");
  const [whtPreview, setWhtPreview] = useState<WhtPreview | null>(null);
  const [categoryAccountId, setCategoryAccountId] = useState(
    expenseAccounts[0]?.id ?? "",
  );
  const [cashAccountId, setCashAccountId] = useState(cashAccounts[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function runServerWhtEvaluation(): Promise<WhtPreview | null> {
    if (!amount || Number(amount) <= 0) return null;
    const res = await fetch("/api/tax", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "evaluateWht",
        classification: "SUPPLIER_PAYMENT",
        supplyType,
        supplierStatus,
        grossAmountEtb: amount,
        transactionDate: expenseDate,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to evaluate statutory WHT");
      return null;
    }
    setWhtPreview(data.evaluation);
    return data.evaluation as WhtPreview;
  }

  async function submitExpense(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);

    const evaluation = await runServerWhtEvaluation();
    if (!evaluation) return;

    const withholdFromPayment = whtAction === "APPLY_RULE" && evaluation.eligible;
    const whtComplianceStatus = !evaluation.eligible
      ? "NOT_APPLICABLE"
      : withholdFromPayment
        ? supplierStatus === "NO_TIN_OR_LICENSE" || supplierStatus === "UNKNOWN"
          ? "MISSING_TIN_30_RISK"
          : "WITHHELD_COMPLIANT"
        : "PAID_GROSS_WHT_GAP";

    const res = await fetch("/api/finance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "recordExpense",
        vendorName,
        supplierTin: supplierTin || null,
        supplierStatus,
        supplyType,
        description,
        amountEtb: amount,
        whtRuleId: evaluation.ruleId,
        whtRatePercent: withholdFromPayment ? evaluation.ratePercent : "0",
        whtWithheldEtb: withholdFromPayment ? evaluation.whtAmountEtb : "0",
        whtComplianceStatus,
        status: expenseStatus,
        categoryAccountId,
        cashAccountId: expenseStatus === "PAID" ? cashAccountId : null,
        expenseDate,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to record expense");
      return;
    }
    setVendorName("");
    setSupplierTin("");
    setDescription("");
    setAmount("");
    setWhtPreview(null);
    setMessage(
      expenseStatus === "COMMITTED"
        ? "Committed unpaid obligation recorded (deducted from Spendable Cash without double-counting GL payables)."
        : "Expense recorded with versioned statutory WHT evaluation & posted to General Ledger.",
    );
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Expenses & Statutory WHT Compliance
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Server-evaluated Ethiopian Withholding Tax using versioned effective-dated TaxRules (Proclamation 979/2016 & Amendment 1395/2025).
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
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <input
              required
              placeholder="Vendor / Payee"
              value={vendorName}
              onChange={(e) => setVendorName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              placeholder="Supplier TIN (optional)"
              value={supplierTin}
              onChange={(e) => setSupplierTin(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              required
              placeholder="Description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              required
              type="number"
              step="0.01"
              placeholder="Gross ETB"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <select
              value={supplyType}
              onChange={(e) => setSupplyType(e.target.value as typeof supplyType)}
              className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
            >
              <option value="SERVICES">Services (&gt; ETB 10,000 rule)</option>
              <option value="GOODS">Goods (&gt; ETB 20,000 rule)</option>
              <option value="EXEMPT_NON_WHT">Exempt / Non-WHT Outflow</option>
            </select>
            <select
              value={supplierStatus}
              onChange={(e) => setSupplierStatus(e.target.value as typeof supplierStatus)}
              className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
            >
              <option value="TIN_AND_LICENSE">Has Valid TIN & License</option>
              <option value="NO_TIN_OR_LICENSE">No TIN / No Business License</option>
              <option value="EXEMPT_MICRO_OR_GOV">Exempt Supplier (Micro / Gov)</option>
              <option value="UNKNOWN">Supplier TIN Unknown</option>
            </select>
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
            <input
              type="date"
              value={expenseDate}
              onChange={(e) => setExpenseDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
            />
            <select
              value={expenseStatus}
              onChange={(e) => setExpenseStatus(e.target.value as "PAID" | "COMMITTED")}
              className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
            >
              <option value="PAID">Paid Now (Post to GL)</option>
              <option value="COMMITTED">Committed Unpaid Obligation</option>
            </select>
            {expenseStatus === "PAID" ? (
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
            ) : (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                Unpaid obligation: no cash credited yet
              </div>
            )}
            <select
              value={whtAction}
              onChange={(e) => setWhtAction(e.target.value as typeof whtAction)}
              className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
            >
              <option value="APPLY_RULE">Withhold per Statutory WHT Rule</option>
              <option value="PAID_GROSS_GAP">Paid Gross Without Withholding</option>
            </select>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={runServerWhtEvaluation}
                className="rounded-lg border border-[#1e4d9b] px-3 py-2 text-xs font-semibold text-[#1e4d9b]"
              >
                Check WHT
              </button>
              <button className="flex-1 rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white">
                Record Expense
              </button>
            </div>
          </div>

          {whtPreview ? (
            <div
              className={`rounded-lg border p-3 text-xs ${
                whtPreview.requiresProfessionalReview
                  ? "border-amber-300 bg-amber-50 text-amber-950"
                  : whtPreview.eligible
                    ? "border-blue-200 bg-blue-50 text-slate-800"
                    : "border-slate-200 bg-slate-50 text-slate-700"
              }`}
            >
              <p className="font-semibold">
                {whtPreview.eligible
                  ? `WHT Triggered: ${whtPreview.ratePercent}% = ETB ${whtPreview.whtAmountEtb}`
                  : "WHT Not Triggered"}
                {whtPreview.ruleCode ? ` · Rule ${whtPreview.ruleCode}` : ""}
                {whtPreview.documentIdentifier ? ` (${whtPreview.documentIdentifier} ${whtPreview.articleNumber ?? ""})` : ""}
              </p>
              <p className="mt-0.5 text-[11px]">{whtPreview.reason}</p>
              {whtPreview.boundaryWarnings.map((w, i) => (
                <p key={i} className="mt-1 font-medium text-amber-800">
                  ⚠ {w}
                </p>
              ))}
            </div>
          ) : null}
        </form>
      ) : null}

      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <h2 className="mb-3 text-base font-semibold text-slate-900">
          Operating Expenses & Commitments ({expenses.length})
        </h2>
        {expenses.length === 0 ? (
          <p className="text-sm text-slate-500">No operating expenses recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {expenses.map((ex) => (
              <div key={ex.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <p className="font-semibold text-slate-900">
                    {ex.vendorName} — {ex.description}
                  </p>
                  <p className="text-slate-500">
                    {ex.expenseDate} · {ex.categoryName} · {ex.supplyType} · {ex.supplierStatus}
                    {ex.supplierTin ? ` · TIN: ${ex.supplierTin}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <span className="font-semibold text-slate-900">
                    Gross ETB {ex.amountEtb}
                  </span>
                  {Number(ex.whtWithheldEtb) > 0 ? (
                    <p className="text-[11px] text-emerald-700">
                      WHT ({ex.whtRatePercent}%): ETB {ex.whtWithheldEtb} · Net: ETB {ex.netPaidEtb}
                    </p>
                  ) : null}
                  <div className="mt-0.5 flex justify-end gap-1">
                    <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                      {ex.status}
                    </span>
                    <span className="inline-block rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                      {ex.whtComplianceStatus}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
