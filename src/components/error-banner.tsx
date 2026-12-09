"use client";

import React from "react";
import { AlertCircle, X } from "lucide-react";
import { normalizeErrorToUi, type NormalizedUiError } from "@/lib/error-mapper";

interface ErrorBannerProps {
  error: NormalizedUiError | string | null;
  onDismiss?: () => void;
}

export function ErrorBanner({ error, onDismiss }: ErrorBannerProps) {
  if (!error) return null;

  const uiError: NormalizedUiError =
    typeof error === "string" ? normalizeErrorToUi({ message: error }) : error;

  return (
    <div
      role="alert"
      className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 shadow-xs"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
          <div className="space-y-1">
            <p className="font-semibold text-red-950">{uiError.title}</p>
            <p className="text-xs text-red-800">{uiError.message}</p>
            {uiError.fieldErrors ? (
              <ul className="list-disc pl-4 text-xs text-red-800">
                {Object.entries(uiError.fieldErrors).map(([field, msgs]) => (
                  <li key={field}>
                    <strong className="capitalize">{field}:</strong> {msgs.join(", ")}
                  </li>
                ))}
              </ul>
            ) : null}
            {uiError.hint ? (
              <p className="text-[11px] font-medium text-red-700">
                Tip: {uiError.hint}
              </p>
            ) : null}
            {uiError.requestId ? (
              <p className="font-mono text-[10px] text-red-500">
                Reference ID: {uiError.requestId}
              </p>
            ) : null}
          </div>
        </div>
        {onDismiss ? (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss error"
            className="rounded p-1 text-red-500 hover:bg-red-100 hover:text-red-800"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>
    </div>
  );
}
