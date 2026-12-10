"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Upload, CheckCircle2, AlertTriangle, Sparkles } from "lucide-react";
import { ErrorBanner } from "@/components/error-banner";
import { apiRequest } from "@/lib/api-client";
import type { NormalizedUiError } from "@/lib/error-mapper";

interface InboxItemRow {
  id: string;
  sourceChannel: string;
  rawContent: string;
  externalRef: string | null;
  direction: string;
  classification: string;
  classificationConfidence: string;
  classificationReason: string | null;
  counterpartyName: string;
  amountEtb: string;
  occurredAt: string;
  whtFlag: string;
  suggestedWht3Etb: string;
  suggestedWht30Etb: string;
  whtComplianceNote: string | null;
  matchedEntityType: string | null;
  matchedEntityId: string | null;
  matchConfidence: string | null;
  matchReasons: string[];
  status: string;
}

const CLASSIFICATION_OPTIONS = [
  { value: "CUSTOMER_RECEIPT", label: "Customer Receipt" },
  { value: "SUPPLIER_PAYMENT", label: "Supplier Payment" },
  { value: "INTERNAL_TRANSFER", label: "Transfer Between Own Accounts" },
  { value: "LOAN_PROCEEDS", label: "Loan Proceeds (Liability)" },
  { value: "LOAN_REPAYMENT", label: "Loan Repayment" },
  { value: "OWNER_CONTRIBUTION", label: "Owner Contribution (Equity)" },
  { value: "OWNER_WITHDRAWAL", label: "Owner Withdrawal (Drawings)" },
  { value: "CUSTOMER_REFUND", label: "Customer Refund" },
  { value: "SUPPLIER_REFUND", label: "Supplier Refund" },
  { value: "TUTOR_OR_CONTRACTOR_PAYOUT", label: "Contractor / Staff Payout" },
  { value: "PAYROLL", label: "Staff Payroll" },
  { value: "BANK_CHARGE", label: "Bank Service Charge (Non-WHT)" },
  { value: "UNCERTAIN", label: "Uncertain — Hold for Clarification" },
];

interface Props {
  canWrite: boolean;
  items: InboxItemRow[];
  expenseAccounts: Array<{ id: string; label: string; systemRole: string | null }>;
  cashAccounts: Array<{ id: string; name: string }>;
  payoutClassificationLabel?: string;
}

const SAMPLE_CBE_SMS =
  "Dear Customer, You have transfered ETB 27,000.00 to Tigist Mulugeta on 09/12/2026. Ref: FT26343MURAL";
const SAMPLE_TELEBIRR_SMS =
  "You have received ETB 20,000.00 from Blue Nile Trading on 09-12-2026. Transaction ID: BKL882311.";
const SAMPLE_CSV =
  "Date,Description,Debit,Credit,Reference\n2026-12-09,Office Rent Landlord,15000,0,FT26343RENT\n2026-12-09,Client Retainer Deposit,0,40000,FT26343DEP1";

export function CommandInboxClient({
  canWrite,
  items,
  expenseAccounts,
  cashAccounts,
  payoutClassificationLabel = "Contractor / Staff Payout",
}: Props) {
  const router = useRouter();
  const [rawText, setRawText] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<NormalizedUiError | string | null>(null);

  const [classChoice, setClassChoice] = useState<Record<string, string>>({});
  const [supplyTypeChoice, setSupplyTypeChoice] = useState<Record<string, string>>({});
  const [supplierStatusChoice, setSupplierStatusChoice] = useState<Record<string, string>>({});
  const [targetCashChoice, setTargetCashChoice] = useState<Record<string, string>>({});
  const [whtChoice, setWhtChoice] = useState<Record<string, string>>({});
  const [catChoice, setCatChoice] = useState<Record<string, string>>({});
  const [cashChoice, setCashChoice] = useState<Record<string, string>>({});
  const [partyOverride, setPartyOverride] = useState<Record<string, string>>({});
  const [tinOverride, setTinOverride] = useState<Record<string, string>>({});

  async function handleIngest(e: React.FormEvent) {
    e.preventDefault();
    if (!rawText.trim()) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const result = await apiRequest<{
        createdCount: number;
        duplicatesSkipped: number;
      }>("/api/inbox", {
        method: "POST",
        body: JSON.stringify({ action: "ingest", rawText }),
        fallbackError: "Could not read transactions from that input.",
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setRawText("");
      setMessage(
        `Extracted ${result.data.createdCount} new transaction(s)` +
          (result.data.duplicatesSkipped > 0
            ? ` (${result.data.duplicatesSkipped} duplicate reference(s) skipped).`
            : " into your review queue."),
      );
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleCsvUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawText(text);
  }

  async function handlePost(item: InboxItemRow, allowDuplicateOverride = false) {
    setError(null);
    setMessage(null);
    const cashAccountId = cashChoice[item.id] ?? cashAccounts[0]?.id;
    if (!cashAccountId) {
      setError("No cash account configured.");
      return;
    }

    const classification = classChoice[item.id] ?? item.classification;
    if (classification === "UNCERTAIN") {
      setError(
        "Uncertain items cannot be posted yet. Select a specific transaction classification or leave it pending for clarification.",
      );
      return;
    }

    const result = await apiRequest("/api/inbox", {
      method: "POST",
      body: JSON.stringify({
        action: "post",
        inboxId: item.id,
        classification,
        supplyType: supplyTypeChoice[item.id] ?? "SERVICES",
        supplierStatus: supplierStatusChoice[item.id] ?? "UNKNOWN",
        whtMode: whtChoice[item.id] ?? "AUTO_FROM_RULE",
        categoryAccountId:
          catChoice[item.id] ??
          expenseAccounts.find((a) => a.systemRole === "OPERATING_EXPENSE")?.id ??
          expenseAccounts[0]?.id,
        cashAccountId,
        targetCashAccountId: targetCashChoice[item.id] ?? cashAccounts[1]?.id ?? null,
        counterpartyName: partyOverride[item.id] || item.counterpartyName,
        supplierTin: tinOverride[item.id] || null,
        receiptReference: item.externalRef,
        allowDuplicateOverride,
      }),
      fallbackError: "Could not post transaction to ledger.",
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMessage(
      `Posted ${classification} (ETB ${item.amountEtb}) to General Ledger with double-entry & idempotency protection.`,
    );
    router.refresh();
  }

  async function handleReconcile(item: InboxItemRow) {
    if (!item.matchedEntityType || !item.matchedEntityId) return;
    if (
      item.matchedEntityType !== "PAYMENT" &&
      item.matchedEntityType !== "EXPENSE"
    ) {
      setError("Only existing PAYMENT or EXPENSE records can be linked without posting.");
      return;
    }
    setError(null);
    setMessage(null);
    const result = await apiRequest("/api/inbox", {
      method: "POST",
      body: JSON.stringify({
        action: "reconcile",
        inboxId: item.id,
        matchedEntityType: item.matchedEntityType,
        matchedEntityId: item.matchedEntityId,
      }),
      fallbackError: "Could not reconcile with existing record.",
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMessage(
      `Reconciled with existing ${item.matchedEntityType} without creating duplicate ledger entries.`,
    );
    router.refresh();
  }

  async function handleIgnore(inboxId: string) {
    setError(null);
    const result = await apiRequest("/api/inbox", {
      method: "POST",
      body: JSON.stringify({ action: "ignore", inboxId }),
      fallbackError: "Could not dismiss transaction.",
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    router.refresh();
  }

  const pending = items.filter((i) => i.status === "PENDING_REVIEW");
  const posted = items
    .filter((i) => i.status === "POSTED" || i.status === "RECONCILED")
    .slice(0, 8);

  return (
    <div className="space-y-6">
      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      {message ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
          {message}
        </div>
      ) : null}

      {canWrite ? (
        <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[#c9a84c]" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Zero-Friction Intake Dropzone (CBE SMS, Telebirr, Bank CSV, Receipt Text)
                </h2>
                <p className="text-xs text-slate-500">
                  Paste 1 or 50 bank/Telebirr SMS messages, upload a CSV statement, or type a transaction—WHT (3%/30%), duplicates, and GL splits are detected automatically.
                </p>
              </div>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
              <Upload className="h-3.5 w-3.5" />
              Load Bank CSV
              <input
                type="file"
                accept=".csv,.txt"
                onChange={handleCsvUpload}
                className="hidden"
              />
            </label>
          </div>

          <div className="mb-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setRawText(SAMPLE_CBE_SMS)}
              className="rounded-full border border-[#1e4d9b]/30 bg-[#eef3fb] px-3 py-1 text-[11px] font-medium text-[#1e4d9b]"
            >
              Try CBE Transfer SMS
            </button>
            <button
              type="button"
              onClick={() => setRawText(SAMPLE_TELEBIRR_SMS)}
              className="rounded-full border border-[#1e4d9b]/30 bg-[#eef3fb] px-3 py-1 text-[11px] font-medium text-[#1e4d9b]"
            >
              Try Telebirr Receipt SMS
            </button>
            <button
              type="button"
              onClick={() => setRawText(SAMPLE_CSV)}
              className="rounded-full border border-[#1e4d9b]/30 bg-[#eef3fb] px-3 py-1 text-[11px] font-medium text-[#1e4d9b]"
            >
              Try Bank CSV Batch
            </button>
          </div>

          <form onSubmit={handleIngest} className="space-y-3">
            <textarea
              rows={3}
              required
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="Paste CBE / Telebirr SMS notifications, bank CSV lines, or write e.g. 'Paid mural artist 27000 ETB from CBE'..."
              className="w-full rounded-lg border border-slate-300 p-3 text-xs outline-none focus:border-[#1e4d9b]"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163a76] disabled:opacity-50"
            >
              {busy ? "Extracting..." : "Analyze & Stage for Approval"}
            </button>
          </form>
        </section>
      ) : null}

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <h2 className="mb-4 text-base font-semibold text-slate-900">
          Approval Queue ({pending.length})
        </h2>

        {pending.length === 0 ? (
          <p className="text-sm text-slate-500">
            Inbox is clear. Paste a CBE/Telebirr SMS or CSV above to stage transactions without filling out manual ERP forms.
          </p>
        ) : (
          <div className="space-y-4">
            {pending.map((item) => {
              const activeClass = classChoice[item.id] ?? item.classification;
              const isUncertain = activeClass === "UNCERTAIN";
              const isSupplierOrPayout =
                activeClass === "SUPPLIER_PAYMENT" ||
                activeClass === "TUTOR_OR_CONTRACTOR_PAYOUT";
              const isTransfer = activeClass === "INTERNAL_TRANSFER";
              const whtTriggered =
                item.whtFlag === "WHT_SERVICES_TRIGGERED" ||
                item.whtFlag === "WHT_GOODS_TRIGGERED";
              const selectedWht = whtChoice[item.id] ?? "AUTO_FROM_RULE";
              const matchConfPct = item.matchConfidence
                ? Math.round(Number(item.matchConfidence) * 100)
                : 0;
              const canReconcileLink =
                item.matchedEntityType === "PAYMENT" ||
                item.matchedEntityType === "EXPENSE";

              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200 p-4 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-semibold ${
                          item.direction === "INFLOW"
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-amber-50 text-amber-800"
                        }`}
                      >
                        {item.direction} · ETB {item.amountEtb}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 font-semibold ${
                          isUncertain
                            ? "bg-purple-100 text-purple-800"
                            : "bg-blue-50 text-[#1e4d9b]"
                        }`}
                      >
                        {activeClass}
                      </span>
                      <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-600">
                        {item.sourceChannel}
                      </span>
                      {item.externalRef ? (
                        <span className="font-mono text-[11px] text-slate-500">
                          Ref: {item.externalRef}
                        </span>
                      ) : null}
                    </div>
                    <span className="text-slate-400">{item.occurredAt.slice(0, 10)}</span>
                  </div>

                  <p className="mt-2 rounded bg-slate-50 p-2 font-mono text-[11px] text-slate-600">
                    {item.rawContent}
                  </p>

                  {item.classificationReason ? (
                    <p className="mt-1.5 text-[11px] text-slate-500">
                      Classification basis: {item.classificationReason} (Confidence{" "}
                      {Math.round(Number(item.classificationConfidence) * 100)}%)
                    </p>
                  ) : null}

                  {item.matchedEntityId ? (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-indigo-950">
                      <div>
                        <p className="font-semibold">
                          Reconciliation Match ({matchConfPct}% confidence) — Existing{" "}
                          {item.matchedEntityType}
                        </p>
                        {item.matchReasons.length > 0 ? (
                          <p className="text-[11px] text-indigo-800">
                            {item.matchReasons.join(" · ")}
                          </p>
                        ) : null}
                      </div>
                      {canWrite && canReconcileLink ? (
                        <button
                          type="button"
                          onClick={() => handleReconcile(item)}
                          className="rounded-lg bg-indigo-700 px-3 py-1.5 font-semibold text-white hover:bg-indigo-800"
                        >
                          Reconcile (Prevent Duplicate Posting)
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  {item.whtComplianceNote ? (
                    <div
                      className={`mt-2 flex items-start gap-2 rounded-lg px-3 py-2 ${
                        whtTriggered
                          ? "bg-[#fbf7eb] text-[#7a5d14]"
                          : "bg-[#eef3fb] text-[#1e4d9b]"
                      }`}
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{item.whtComplianceNote}</span>
                    </div>
                  ) : null}

                  {canWrite ? (
                    <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-4">
                      <select
                        value={activeClass}
                        onChange={(e) =>
                          setClassChoice((p) => ({ ...p, [item.id]: e.target.value }))
                        }
                        className="rounded border border-slate-300 px-2 py-1.5 font-semibold text-slate-800"
                      >
                        {CLASSIFICATION_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.value === "TUTOR_OR_CONTRACTOR_PAYOUT"
                              ? payoutClassificationLabel
                              : opt.label}
                          </option>
                        ))}
                      </select>
                      <input
                        value={partyOverride[item.id] ?? item.counterpartyName}
                        onChange={(e) =>
                          setPartyOverride((p) => ({ ...p, [item.id]: e.target.value }))
                        }
                        placeholder="Counterparty"
                        className="rounded border border-slate-300 px-2 py-1.5"
                      />
                      <select
                        value={cashChoice[item.id] ?? cashAccounts[0]?.id ?? ""}
                        onChange={(e) =>
                          setCashChoice((p) => ({ ...p, [item.id]: e.target.value }))
                        }
                        className="rounded border border-slate-300 px-2 py-1.5"
                      >
                        {cashAccounts.map((ca) => (
                          <option key={ca.id} value={ca.id}>
                            {isTransfer ? `From: ${ca.name}` : ca.name}
                          </option>
                        ))}
                      </select>

                      {isTransfer ? (
                        <select
                          value={targetCashChoice[item.id] ?? cashAccounts[1]?.id ?? ""}
                          onChange={(e) =>
                            setTargetCashChoice((p) => ({
                              ...p,
                              [item.id]: e.target.value,
                            }))
                          }
                          className="rounded border border-slate-300 px-2 py-1.5"
                        >
                          {cashAccounts.map((ca) => (
                            <option key={ca.id} value={ca.id}>
                              To: {ca.name}
                            </option>
                          ))}
                        </select>
                      ) : isSupplierOrPayout ? (
                        <>
                          <select
                            value={
                              catChoice[item.id] ??
                              expenseAccounts.find((a) => a.systemRole === "OPERATING_EXPENSE")
                                ?.id ??
                              expenseAccounts[0]?.id ??
                              ""
                            }
                            onChange={(e) =>
                              setCatChoice((p) => ({ ...p, [item.id]: e.target.value }))
                            }
                            className="rounded border border-slate-300 px-2 py-1.5"
                          >
                            {expenseAccounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.label}
                              </option>
                            ))}
                          </select>
                          <select
                            value={supplyTypeChoice[item.id] ?? "SERVICES"}
                            onChange={(e) =>
                              setSupplyTypeChoice((p) => ({
                                ...p,
                                [item.id]: e.target.value,
                              }))
                            }
                            className="rounded border border-slate-300 px-2 py-1.5"
                          >
                            <option value="SERVICES">Services (&gt;10k WHT)</option>
                            <option value="GOODS">Goods (&gt;20k WHT)</option>
                            <option value="EXEMPT_NON_WHT">Exempt / Non-WHT</option>
                          </select>
                          <select
                            value={supplierStatusChoice[item.id] ?? "UNKNOWN"}
                            onChange={(e) =>
                              setSupplierStatusChoice((p) => ({
                                ...p,
                                [item.id]: e.target.value,
                              }))
                            }
                            className="rounded border border-slate-300 px-2 py-1.5"
                          >
                            <option value="TIN_AND_LICENSE">Has TIN & License</option>
                            <option value="NO_TIN_OR_LICENSE">No TIN / License</option>
                            <option value="EXEMPT_MICRO_OR_GOV">Exempt Supplier</option>
                            <option value="UNKNOWN">TIN Status Unknown</option>
                          </select>
                          <select
                            value={selectedWht}
                            onChange={(e) =>
                              setWhtChoice((p) => ({ ...p, [item.id]: e.target.value }))
                            }
                            className="rounded border border-slate-300 px-2 py-1.5 font-medium"
                          >
                            <option value="AUTO_FROM_RULE">
                              Auto-Evaluate Versioned TaxRule
                            </option>
                            <option value="WITHHOLD_3_PCT">
                              Force 3% WHT (ETB {item.suggestedWht3Etb})
                            </option>
                            <option value="WITHHOLD_30_PCT">
                              Force 30% Non-TIN (ETB {item.suggestedWht30Etb})
                            </option>
                            <option value="ALREADY_PAID_GROSS">
                              Paid Gross (Flag WHT Gap)
                            </option>
                            <option value="NONE">No WHT (0%)</option>
                          </select>
                          <input
                            value={tinOverride[item.id] ?? ""}
                            onChange={(e) =>
                              setTinOverride((p) => ({ ...p, [item.id]: e.target.value }))
                            }
                            placeholder="Supplier TIN (optional)"
                            className="rounded border border-slate-300 px-2 py-1.5"
                          />
                        </>
                      ) : (
                        <div className="flex items-center text-[11px] text-slate-600">
                          {isUncertain
                            ? "Re-classify above before posting, or leave pending clarification."
                            : `Posts double-entry journal strictly as ${activeClass}.`}
                        </div>
                      )}
                    </div>
                  ) : null}

                  {canWrite ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={isUncertain}
                        onClick={() => handlePost(item, false)}
                        className="rounded-lg bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        Approve & Post to Ledger
                      </button>
                      {canReconcileLink ? (
                        <button
                          type="button"
                          disabled={isUncertain}
                          onClick={() => handlePost(item, true)}
                          className="rounded-lg border border-amber-400 bg-amber-50 px-3 py-1.5 font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-40"
                        >
                          Not a Duplicate — Post Anyway
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => handleIgnore(item.id)}
                        className="rounded-lg border border-slate-300 px-3 py-1.5 font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Ignore
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}

        {posted.length > 0 ? (
          <div className="mt-6 border-t border-slate-200 pt-4">
            <h3 className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
              Recently Posted from Inbox
            </h3>
            <div className="divide-y divide-slate-100 text-xs">
              {posted.map((p) => (
                <div key={p.id} className="flex justify-between py-2">
                  <span>
                    <strong className="text-slate-800">{p.counterpartyName}</strong> ·{" "}
                    {p.sourceChannel} {p.externalRef ? `(${p.externalRef})` : ""}
                  </span>
                  <span className="font-mono font-semibold text-slate-700">
                    {p.direction} ETB {p.amountEtb}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
