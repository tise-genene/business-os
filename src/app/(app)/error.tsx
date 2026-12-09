"use client";

import React from "react";
import { normalizeErrorToUi } from "@/lib/error-mapper";

export default function AppWorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const friendly = normalizeErrorToUi({
    message: error.message,
    fallbackTitle: "Unable to load this workspace",
    fallbackMessage:
      "We hit an unexpected issue while loading this page. Your accounting and tax records are safe.",
    hint: "Click Retry below, or navigate back to Command Inbox.",
  });

  return (
    <div className="mx-auto max-w-xl rounded-xl border border-red-200 bg-white p-6 shadow-xs">
      <h2 className="text-lg font-bold text-red-950">{friendly.title}</h2>
      <p className="mt-2 text-sm text-slate-700">{friendly.message}</p>
      {friendly.hint ? (
        <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">
          {friendly.hint}
        </p>
      ) : null}
      <div className="mt-4 flex gap-3">
        <button
          type="button"
          onClick={reset}
          className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163a76]"
        >
          Retry Page
        </button>
      </div>
    </div>
  );
}
