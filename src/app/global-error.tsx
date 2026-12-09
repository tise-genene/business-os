"use client";

import React from "react";
import { normalizeErrorToUi } from "@/lib/error-mapper";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const friendly = normalizeErrorToUi({
    message: error.message,
    fallbackTitle: "Application Error",
    fallbackMessage:
      "Something unexpected happened. Please reload the page to continue safely.",
  });

  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-slate-50 p-6 font-sans">
        <div className="w-full max-w-md rounded-xl border border-red-200 bg-white p-6 shadow-sm">
          <h1 className="text-lg font-bold text-slate-900">{friendly.title}</h1>
          <p className="mt-2 text-sm text-slate-600">{friendly.message}</p>
          <button
            type="button"
            onClick={reset}
            className="mt-4 rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white"
          >
            Reload Application
          </button>
        </div>
      </body>
    </html>
  );
}
