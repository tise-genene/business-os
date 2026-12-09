"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";

export default function OnboardingPage() {
  const router = useRouter();
  const [name, setName] = useState("Eagle Pathway Education Services PLC");
  const [slug, setSlug] = useState("eagle-pathway");
  const [legalName, setLegalName] = useState("Eagle Pathway Education Services PLC");
  const [tinNumber, setTinNumber] = useState("");
  const [taxpayerCategory, setTaxpayerCategory] = useState("UNSPECIFIED");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          slug,
          legalName: legalName || undefined,
          tinNumber: tinNumber || undefined,
          taxpayerCategory,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to create organization");
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Network error while creating organization");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <span className="inline-block rounded-full bg-[#fbf7eb] px-3 py-1 text-xs font-semibold text-[#8c6d1f] ring-1 ring-[#c9a84c]/40">
          Organization Setup
        </span>
        <h1 className="mt-3 text-xl font-bold text-slate-900">
          Create Your Company Workspace
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Each organization has isolated financial records, double-entry accounts, roles, and audit logs.
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {error ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </div>
          ) : null}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Display Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e4d9b]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Tenant Slug
            </label>
            <input
              type="text"
              required
              pattern="[a-z0-9-]+"
              value={slug}
              onChange={(e) => setSlug(e.target.value.toLowerCase())}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e4d9b]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Registered Legal Name (Optional)
            </label>
            <input
              type="text"
              value={legalName}
              onChange={(e) => setLegalName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e4d9b]"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                TIN Number (Optional)
              </label>
              <input
                type="text"
                value={tinNumber}
                onChange={(e) => setTinNumber(e.target.value)}
                placeholder="Not yet entered"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e4d9b]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Taxpayer Category
              </label>
              <select
                value={taxpayerCategory}
                onChange={(e) => setTaxpayerCategory(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e4d9b]"
              >
                <option value="UNSPECIFIED">Unspecified (Confirm Later)</option>
                <option value="VAT_REGISTERED">VAT Registered</option>
                <option value="TOT_APPLICABLE">Turnover Tax (TOT)</option>
                <option value="EXEMPT">Exempt</option>
              </select>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#1e4d9b] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#163a76] disabled:opacity-50"
          >
            {loading ? "Initializing workspace..." : "Create Organization & Continue"}
          </button>
        </form>
      </div>
    </div>
  );
}
