"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ErrorBanner } from "@/components/error-banner";
import { apiRequest } from "@/lib/api-client";
import type { NormalizedUiError } from "@/lib/error-mapper";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<NormalizedUiError | string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const result = await apiRequest<{ activeOrganizationId?: string | null }>(
        "/api/auth/login",
        {
          method: "POST",
          body: JSON.stringify({ email, password }),
          fallbackError: "Could not sign in.",
        },
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(result.data.activeOrganizationId ? "/dashboard" : "/onboarding");
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#1e4d9b] font-bold text-[#c9a84c]">
            EP
          </div>
          <div>
            <h1 className="text-lg font-bold text-slate-900">Eagle Pathway Business OS</h1>
            <p className="text-xs text-slate-500">
              Financial & Operations Control Platform
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <ErrorBanner error={error} onDismiss={() => setError(null)} />

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Work Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="founder@eaglepathway.et"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e4d9b] focus:ring-2 focus:ring-[#1e4d9b]/15"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e4d9b] focus:ring-2 focus:ring-[#1e4d9b]/15"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#1e4d9b] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#163a76] disabled:opacity-50"
          >
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-600">
          Need an account?{" "}
          <Link href="/register" className="font-semibold text-[#1e4d9b] hover:underline">
            Create user account
          </Link>
        </p>
      </div>
    </div>
  );
}
