"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldAlert, ShieldCheck, FileText, Radio } from "lucide-react";

interface SourceRow {
  id: string;
  name: string;
  organizationName: string;
  sourceType: string;
  officialWebsiteUrl: string | null;
  telegramChannelUrl: string | null;
  telegramHandle: string | null;
  jurisdiction: string;
  topics: string[];
  authorityLevel: string;
  verificationStatus: string;
  verificationNotes: string | null;
  verifiedByName: string | null;
  announcementsCount: number;
  documentsCount: number;
}

interface AnnouncementRow {
  id: string;
  sourceName: string;
  sourceUrl: string | null;
  rawText: string;
  language: string;
  classification: string;
  reviewStatus: string;
  severity: string;
  contentHash: string;
  publishedAt: string | null;
}

interface DocumentRow {
  id: string;
  title: string;
  documentIdentifier: string | null;
  sourceName: string;
  taxCategory: string;
  documentType: string;
  versionNumber: number;
  reviewStatus: string;
  contentHash: string;
  effectiveDate: string | null;
  supersedesTitle: string | null;
}

export function RegulatoryClient({
  canManageSources,
  canReview,
  canApprove,
  sources,
  announcements,
  documents,
}: {
  canManageSources: boolean;
  canReview: boolean;
  canApprove: boolean;
  sources: SourceRow[];
  announcements: AnnouncementRow[];
  documents: DocumentRow[];
}) {
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [docTitle, setDocTitle] = useState("");
  const [docIdentifier, setDocIdentifier] = useState("");
  const [docSourceId, setDocSourceId] = useState(sources[0]?.id ?? "");
  const [docTaxCategory, setDocTaxCategory] = useState("VAT");
  const [docType, setDocType] = useState("DIRECTIVE");
  const [docEffectiveDate, setDocEffectiveDate] = useState("");
  const [docText, setDocText] = useState("");

  async function handleVerifySource(sourceId: string, status: "VERIFIED" | "REJECTED") {
    setError(null);
    setMessage(null);
    setBusyId(sourceId);
    try {
      const res = await fetch("/api/regulatory/sources", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceId,
          status,
          verificationNotes:
            status === "VERIFIED"
              ? "Verified against official Ethiopian government publication link."
              : "Rejected by reviewer pending official confirmation.",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to update source verification");
        return;
      }
      setMessage(`Source marked as ${status}.`);
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function handleReviewAnnouncement(
    announcementId: string,
    decision: "APPROVED" | "REJECTED" | "NEEDS_LEGAL_COUNSEL",
  ) {
    setError(null);
    setMessage(null);
    setBusyId(announcementId);
    try {
      const res = await fetch("/api/regulatory/announcements", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          announcementId,
          decision,
          reviewNotes: `Reviewed in Regulatory Workspace (${decision}).`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to review announcement");
        return;
      }
      setMessage(`Announcement updated to ${decision}.`);
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  async function handleRegisterDocument(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);
    const res = await fetch("/api/regulatory/documents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceId: docSourceId,
        documentIdentifier: docIdentifier || null,
        title: docTitle,
        jurisdiction: "FEDERAL",
        taxCategory: docTaxCategory,
        documentType: docType,
        effectiveDate: docEffectiveDate || null,
        extractedText: docText,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Failed to register document");
      return;
    }
    setDocTitle("");
    setDocIdentifier("");
    setDocText("");
    setMessage("Document registered in PENDING review status with SHA-256 provenance.");
    router.refresh();
  }

  async function handleReviewDocument(documentId: string, decision: "APPROVED" | "REJECTED") {
    setError(null);
    setMessage(null);
    setBusyId(documentId);
    try {
      const res = await fetch("/api/regulatory/documents", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentId,
          decision,
          reviewNotes: `Document ${decision.toLowerCase()} by authorized reviewer.`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Failed to update document status");
        return;
      }
      setMessage(`Document ${decision.toLowerCase()}.`);
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Ethiopian Regulatory Intelligence & Review
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Source-grounded compliance pipeline. Unverified sources and unapproved documents never become authoritative tax rules.
        </p>
      </div>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          {error}
        </div>
      ) : null}
      {message ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
          {message}
        </div>
      ) : null}

      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Radio className="h-5 w-5 text-[#1e4d9b]" />
            <h2 className="text-base font-semibold text-slate-900">
              Official Source Registry ({sources.length})
            </h2>
          </div>
          {canManageSources ? (
            <span className="text-xs text-slate-500">
              Telegram channels stay UNVERIFIED until confirmed against .gov.et links
            </span>
          ) : null}
        </div>

        {sources.length === 0 ? (
          <p className="text-sm text-slate-500">
            No regulatory sources registered yet. Run <code className="rounded bg-slate-100 px-1.5 py-0.5">npm run db:seed</code> to populate initial Ethiopian institutions.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4">Source / Institution</th>
                  <th className="py-2 pr-4">Type & Jurisdiction</th>
                  <th className="py-2 pr-4">Endpoint</th>
                  <th className="py-2 pr-4">Verification</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sources.map((s) => (
                  <tr key={s.id} className="align-top">
                    <td className="py-3 pr-4">
                      <p className="font-semibold text-slate-900">{s.name}</p>
                      <p className="text-xs text-slate-500">{s.organizationName}</p>
                    </td>
                    <td className="py-3 pr-4 text-xs text-slate-600">
                      <p className="font-medium">{s.sourceType}</p>
                      <p>{s.jurisdiction}</p>
                    </td>
                    <td className="py-3 pr-4 text-xs">
                      {s.officialWebsiteUrl ? (
                        <div className="truncate text-[#1e4d9b]">{s.officialWebsiteUrl}</div>
                      ) : null}
                      {s.telegramChannelUrl ? (
                        <div className="truncate text-slate-600">{s.telegramChannelUrl}</div>
                      ) : null}
                    </td>
                    <td className="py-3 pr-4">
                      {s.verificationStatus === "VERIFIED" ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          VERIFIED
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
                          <ShieldAlert className="h-3.5 w-3.5" />
                          {s.verificationStatus}
                        </span>
                      )}
                      {s.verificationNotes ? (
                        <p className="mt-1 max-w-xs text-[11px] text-slate-500">
                          {s.verificationNotes}
                        </p>
                      ) : null}
                    </td>
                    <td className="py-3">
                      {canApprove && s.verificationStatus !== "VERIFIED" ? (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => handleVerifySource(s.id, "VERIFIED")}
                            className="rounded bg-[#1e4d9b] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#163a76]"
                          >
                            Verify
                          </button>
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => handleVerifySource(s.id, "REJECTED")}
                            className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400">
                          {s.verifiedByName ? `By ${s.verifiedByName}` : "No action"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Ingested Announcements Queue ({announcements.length})
          </h2>
          {announcements.length === 0 ? (
            <p className="text-sm text-slate-500">
              No announcements ingested yet. Run <code className="rounded bg-slate-100 px-1.5 py-0.5">npm run regulatory:check</code> after verifying a Telegram channel.
            </p>
          ) : (
            <div className="space-y-3">
              {announcements.map((a) => (
                <div
                  key={a.id}
                  className="rounded-lg border border-slate-200 p-3.5 text-sm"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#1e4d9b]">{a.sourceName}</span>
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                      {a.classification} · {a.reviewStatus}
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-xs text-slate-700">
                    {a.rawText}
                  </p>
                  <p className="mt-1.5 font-mono text-[10px] text-slate-400">
                    SHA-256: {a.contentHash.slice(0, 20)}...
                  </p>
                  {a.reviewStatus === "PENDING" && (canReview || canApprove) ? (
                    <div className="mt-2.5 flex gap-2">
                      {canApprove ? (
                        <button
                          type="button"
                          onClick={() => handleReviewAnnouncement(a.id, "APPROVED")}
                          className="rounded bg-[#1e4d9b] px-2.5 py-1 text-xs font-medium text-white"
                        >
                          Approve
                        </button>
                      ) : null}
                      {canReview ? (
                        <button
                          type="button"
                          onClick={() =>
                            handleReviewAnnouncement(a.id, "NEEDS_LEGAL_COUNSEL")
                          }
                          className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800"
                        >
                          Flag Legal Counsel
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
            <div className="mb-3 flex items-center gap-2">
              <FileText className="h-5 w-5 text-[#1e4d9b]" />
              <h2 className="text-base font-semibold text-slate-900">
                Legal Documents & Version Provenance ({documents.length})
              </h2>
            </div>

            {documents.length === 0 ? (
              <p className="text-sm text-slate-500">
                No legal documents registered yet.
              </p>
            ) : (
              <div className="space-y-3">
                {documents.map((d) => (
                  <div
                    key={d.id}
                    className="rounded-lg border border-slate-200 p-3.5 text-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-900">
                          {d.title} (v{d.versionNumber})
                        </p>
                        <p className="text-xs text-slate-500">
                          {d.sourceName} · {d.taxCategory} · {d.documentType}
                          {d.effectiveDate ? ` · Effective ${d.effectiveDate}` : ""}
                        </p>
                      </div>
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        {d.reviewStatus}
                      </span>
                    </div>
                    {canApprove && d.reviewStatus === "PENDING" ? (
                      <div className="mt-2.5 flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleReviewDocument(d.id, "APPROVED")}
                          className="rounded bg-[#1e4d9b] px-2.5 py-1 text-xs font-medium text-white"
                        >
                          Approve Rule Source
                        </button>
                        <button
                          type="button"
                          onClick={() => handleReviewDocument(d.id, "REJECTED")}
                          className="rounded border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700"
                        >
                          Reject
                        </button>
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>

          {canReview && sources.length > 0 ? (
            <form
              onSubmit={handleRegisterDocument}
              className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs space-y-3"
            >
              <h3 className="text-sm font-semibold text-slate-900">
                Register Official Document for Review
              </h3>
              <select
                value={docSourceId}
                onChange={(e) => setDocSourceId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Document title"
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  placeholder="Identifier (e.g. Proc. 1341/2024)"
                  value={docIdentifier}
                  onChange={(e) => setDocIdentifier(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  placeholder="Tax category"
                  value={docTaxCategory}
                  onChange={(e) => setDocTaxCategory(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
                <select
                  value={docType}
                  onChange={(e) => setDocType(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="PROCLAMATION">Proclamation</option>
                  <option value="REGULATION">Regulation</option>
                  <option value="DIRECTIVE">Directive</option>
                  <option value="AMENDMENT">Amendment</option>
                  <option value="DRAFT_LEGISLATION">Draft Legislation</option>
                </select>
                <input
                  type="date"
                  value={docEffectiveDate}
                  onChange={(e) => setDocEffectiveDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <textarea
                required
                rows={3}
                placeholder="Paste extracted Amharic or English legal text..."
                value={docText}
                onChange={(e) => setDocText(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#163a76]"
              >
                Register Document (Pending Approval)
              </button>
            </form>
          ) : null}
        </div>
      </section>
    </div>
  );
}
