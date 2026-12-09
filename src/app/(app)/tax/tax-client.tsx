"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ErrorBanner } from "@/components/error-banner";
import { apiRequest } from "@/lib/api-client";
import type { NormalizedUiError } from "@/lib/error-mapper";

interface Props {
  canReview: boolean;
  canApprove: boolean;
  taxpayerCategory: string;
  tinNumber: string;
  approvedDocs: Array<{ id: string; title: string; documentIdentifier: string | null }>;
  rules: Array<{
    id: string;
    ruleCode: string;
    name: string;
    taxCategory: string;
    taxpayerCategory: string;
    transactionScope: string;
    ratePercent: string | null;
    thresholdEtb: string | null;
    thresholdOperator: string;
    legalInterpretationStatus: string;
    boundaryNote: string | null;
    effectiveFrom: string;
    effectiveTo: string | null;
    approvalStatus: string;
    documentTitle: string;
    documentIdentifier: string | null;
    articleNumber: string | null;
  }>;
  periods: Array<{
    id: string;
    taxCategory: string;
    periodLabel: string;
    ethiopianPeriodLabel: string;
    filingDueDate: string;
    status: string;
  }>;
}

export function TaxClient({
  canReview,
  canApprove,
  taxpayerCategory,
  tinNumber,
  approvedDocs,
  rules,
  periods,
}: Props) {
  const router = useRouter();
  const [calcAmount, setCalcAmount] = useState("10000");
  const [calcCategory, setCalcCategory] = useState("VAT");
  const [calcDate, setCalcDate] = useState(new Date().toISOString().slice(0, 10));
  const [calcResult, setCalcResult] = useState<string | null>(null);
  const [whtAmount, setWhtAmount] = useState("20001");
  const [whtSupplyType, setWhtSupplyType] = useState<"GOODS" | "SERVICES" | "EXEMPT_NON_WHT">(
    "GOODS",
  );
  const [whtSupplierStatus, setWhtSupplierStatus] = useState<
    "TIN_AND_LICENSE" | "NO_TIN_OR_LICENSE" | "EXEMPT_MICRO_OR_GOV"
  >("TIN_AND_LICENSE");
  const [whtDate, setWhtDate] = useState(new Date().toISOString().slice(0, 10));
  const [whtResult, setWhtResult] = useState<string | null>(null);

  const [ruleCode, setRuleCode] = useState("");
  const [ruleName, setRuleName] = useState("");
  const [ruleDocId, setRuleDocId] = useState(approvedDocs[0]?.id ?? "");
  const [ruleRate, setRuleRate] = useState("");
  const [ruleEffective, setRuleEffective] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [error, setError] = useState<NormalizedUiError | string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function evaluateTax(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const result = await apiRequest<{
      calculation: {
        status: string;
        taxAmountEtb?: string;
        message: string;
        rule?: { documentTitle: string };
      };
    }>("/api/tax", {
      method: "POST",
      body: JSON.stringify({
        action: "calculateTax",
        amountEtb: calcAmount,
        taxCategory: calcCategory,
        taxpayerCategory:
          taxpayerCategory === "UNSPECIFIED" ? "VAT_REGISTERED" : taxpayerCategory,
        asOfDate: calcDate,
      }),
      fallbackError: "Could not evaluate tax rule.",
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const c = result.data.calculation;
    setCalcResult(
      c.status === "CALCULATED" && c.rule
        ? `ETB ${c.taxAmountEtb} — ${c.message} (Source: ${c.rule.documentTitle})`
        : c.message,
    );
  }

  async function evaluateWhtRule(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const result = await apiRequest<{
      evaluation: {
        eligible: boolean;
        ratePercent: string;
        whtAmountEtb: string;
        reason: string;
        documentIdentifier?: string | null;
        articleNumber?: string | null;
        boundaryWarnings?: string[];
      };
    }>("/api/tax", {
      method: "POST",
      body: JSON.stringify({
        action: "evaluateWht",
        classification: "SUPPLIER_PAYMENT",
        supplyType: whtSupplyType,
        supplierStatus: whtSupplierStatus,
        grossAmountEtb: whtAmount,
        transactionDate: whtDate,
      }),
      fallbackError: "Could not evaluate WHT rule.",
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    const ev = result.data.evaluation;
    const warning =
      ev.boundaryWarnings && ev.boundaryWarnings.length > 0
        ? ` ⚠ ${ev.boundaryWarnings.join(" ")}`
        : "";
    setWhtResult(
      `${ev.eligible ? `WHT ${ev.ratePercent}% = ETB ${ev.whtAmountEtb}` : "ETB 0.00 (Not Triggered)"} · ${ev.reason}${
        ev.documentIdentifier ? ` [Source: ${ev.documentIdentifier} ${ev.articleNumber ?? ""}]` : ""
      }${warning}`,
    );
  }

  async function proposeRule(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const result = await apiRequest("/api/tax", {
      method: "POST",
      body: JSON.stringify({
        action: "createRule",
        documentId: ruleDocId,
        ruleCode,
        name: ruleName,
        taxCategory: calcCategory,
        taxpayerCategory:
          taxpayerCategory === "UNSPECIFIED" ? "VAT_REGISTERED" : taxpayerCategory,
        calculationMethod: "PERCENTAGE",
        ratePercent: ruleRate,
        effectiveFrom: ruleEffective,
      }),
      fallbackError: "Could not propose tax rule.",
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setRuleCode("");
    setRuleName("");
    setRuleRate("");
    setMessage("Tax rule proposed in PENDING status (requires human approval).");
    router.refresh();
  }

  async function decideRule(taxRuleId: string, decision: "APPROVED" | "REJECTED") {
    setError(null);
    const result = await apiRequest("/api/tax", {
      method: "PATCH",
      body: JSON.stringify({
        taxRuleId,
        decision,
        notes: `Rule ${decision.toLowerCase()} in Tax & Compliance workspace.`,
      }),
      fallbackError: "Could not update tax rule status.",
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setMessage(`Tax rule ${decision.toLowerCase()}.`);
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Tax & Compliance</h1>
        <p className="mt-1 text-sm text-slate-600">
          Taxpayer Category: <strong>{taxpayerCategory}</strong> · TIN:{" "}
          <strong>{tinNumber}</strong>. Only human-approved effective-dated rules are executed.
        </p>
      </div>

      <ErrorBanner error={error} onDismiss={() => setError(null)} />
      {message ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
          {message}
        </div>
      ) : null}

      <form
        onSubmit={evaluateTax}
        className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        <h2 className="text-sm font-semibold text-slate-900">
          Effective-Dated Tax Rule Evaluator
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          <input
            type="number"
            step="0.01"
            value={calcAmount}
            onChange={(e) => setCalcAmount(e.target.value)}
            placeholder="Base Amount ETB"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            value={calcCategory}
            onChange={(e) => setCalcCategory(e.target.value)}
            placeholder="Category (VAT / WHT)"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            type="date"
            value={calcDate}
            onChange={(e) => setCalcDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white">
            Evaluate Verified Rule
          </button>
        </div>
        {calcResult ? (
          <div className="rounded-lg bg-slate-50 p-3 text-xs font-medium text-slate-800">
            {calcResult}
          </div>
        ) : null}
      </form>

      <form
        onSubmit={evaluateWhtRule}
        className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        <h2 className="text-sm font-semibold text-slate-900">
          Statutory WHT Boundary & Agent Eligibility Simulator
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
          <input
            type="number"
            step="0.01"
            value={whtAmount}
            onChange={(e) => setWhtAmount(e.target.value)}
            placeholder="Gross ETB"
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <select
            value={whtSupplyType}
            onChange={(e) => setWhtSupplyType(e.target.value as typeof whtSupplyType)}
            className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
          >
            <option value="GOODS">Goods (&gt; ETB 20,000)</option>
            <option value="SERVICES">Services (&gt; ETB 10,000)</option>
            <option value="EXEMPT_NON_WHT">Exempt / Bank Charge</option>
          </select>
          <select
            value={whtSupplierStatus}
            onChange={(e) => setWhtSupplierStatus(e.target.value as typeof whtSupplierStatus)}
            className="rounded-lg border border-slate-300 px-2 py-2 text-xs"
          >
            <option value="TIN_AND_LICENSE">Has Valid TIN & License</option>
            <option value="NO_TIN_OR_LICENSE">No TIN / License (30%)</option>
            <option value="EXEMPT_MICRO_OR_GOV">Exempt Supplier</option>
          </select>
          <input
            type="date"
            value={whtDate}
            onChange={(e) => setWhtDate(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
          />
          <button className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white">
            Simulate WHT Rule
          </button>
        </div>
        {whtResult ? (
          <div className="rounded-lg bg-slate-50 p-3 text-xs font-medium text-slate-800">
            {whtResult}
          </div>
        ) : null}
      </form>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Versioned Tax Rules ({rules.length})
          </h2>
          {rules.length === 0 ? (
            <p className="text-sm text-slate-500">
              No tax rules registered yet. Approve a legal document under Regulatory Intelligence first, then propose a rule from that source.
            </p>
          ) : (
            <div className="space-y-2">
              {rules.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-900">
                      {r.name} ({r.ruleCode})
                    </p>
                    <p className="text-slate-500">
                      {r.taxCategory} · {r.transactionScope} · {r.ratePercent ?? "0"}%
                      {r.thresholdEtb
                        ? ` (${r.thresholdOperator === "GT" ? ">" : ">="} ETB ${r.thresholdEtb})`
                        : ""}
                      {" · "}Effective {r.effectiveFrom}
                      {r.effectiveTo ? ` to ${r.effectiveTo}` : "+"}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Source: {r.documentIdentifier ?? ""} {r.documentTitle} {r.articleNumber ?? ""}
                    </p>
                    {r.legalInterpretationStatus === "UNRESOLVED_PROFESSIONAL_REVIEW" ? (
                      <p className="mt-1 rounded bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                        ⚠ Professional Review Needed: {r.boundaryNote}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-semibold">
                      {r.approvalStatus}
                    </span>
                    {canApprove && r.approvalStatus === "PENDING" ? (
                      <button
                        type="button"
                        onClick={() => decideRule(r.id, "APPROVED")}
                        className="rounded bg-[#1e4d9b] px-2.5 py-1 font-semibold text-white"
                      >
                        Approve
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          )}

          {canReview && approvedDocs.length > 0 ? (
            <form onSubmit={proposeRule} className="mt-4 space-y-2 border-t border-slate-200 pt-4">
              <p className="text-xs font-semibold text-slate-700">
                Propose Rule from Approved Legal Document
              </p>
              <select
                value={ruleDocId}
                onChange={(e) => setRuleDocId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                {approvedDocs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-4 gap-2">
                <input
                  required
                  placeholder="Rule code"
                  value={ruleCode}
                  onChange={(e) => setRuleCode(e.target.value)}
                  className="rounded border border-slate-300 px-2 py-1.5 text-xs"
                />
                <input
                  required
                  placeholder="Rule name"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  className="rounded border border-slate-300 px-2 py-1.5 text-xs"
                />
                <input
                  required
                  type="number"
                  step="0.01"
                  placeholder="Rate %"
                  value={ruleRate}
                  onChange={(e) => setRuleRate(e.target.value)}
                  className="rounded border border-slate-300 px-2 py-1.5 text-xs"
                />
                <input
                  required
                  type="date"
                  value={ruleEffective}
                  onChange={(e) => setRuleEffective(e.target.value)}
                  className="rounded border border-slate-300 px-2 py-1.5 text-xs"
                />
              </div>
              <button className="rounded bg-[#1e4d9b] px-3 py-1.5 text-xs font-semibold text-white">
                Propose Tax Rule
              </button>
            </form>
          ) : null}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Compliance Periods ({periods.length})
          </h2>
          {periods.length === 0 ? (
            <p className="text-sm text-slate-500">
              No tax periods tracked yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {periods.map((p) => (
                <div key={p.id} className="flex justify-between py-2">
                  <div>
                    <p className="font-semibold">
                      {p.taxCategory} · {p.periodLabel}
                    </p>
                    <p className="text-slate-500">{p.ethiopianPeriodLabel}</p>
                  </div>
                  <span className="text-slate-600">
                    Due {p.filingDueDate} ({p.status})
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
