"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  canQuery: boolean;
  canApprove: boolean;
  initialSessionId: string | null;
  initialMessages: Array<{ id: string; role: string; content: string }>;
  proposedActions: Array<{
    id: string;
    actionType: string;
    summary: string;
    status: string;
    requestedByName: string;
  }>;
}

const SAMPLE_PROMPTS = [
  "We collected 20,000 ETB from a customer. What does this mean for our finances?",
  "We paid 27,000 ETB to a contractor for office decoration. What does this mean?",
  "How much do we owe contractors and staff, and what is our net margin?",
  "Can we afford to hire another employee at 15,000 ETB/month?",
  "What VAT or withholding tax rules apply?",
];

function renderInlineFormatting(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return (
        <strong key={idx} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={idx}
          className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-[#1e4d9b]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("*") && part.endsWith("*")) {
      return (
        <em key={idx} className="italic">
          {part.slice(1, -1)}
        </em>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedCopilotContent({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <div className="space-y-1.5 leading-relaxed">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={i} className="h-1" />;
        }
        if (trimmed.startsWith("### ")) {
          return (
            <h4 key={i} className="pt-1 text-xs font-bold text-[#1e4d9b]">
              {renderInlineFormatting(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith("> ")) {
          return (
            <div
              key={i}
              className="rounded-md border-l-2 border-[#c9a84c] bg-[#fbf7eb] px-3 py-2 text-xs text-slate-800"
            >
              {renderInlineFormatting(trimmed.slice(2))}
            </div>
          );
        }
        if (trimmed.startsWith("- ")) {
          return (
            <div key={i} className="flex gap-2 pl-1">
              <span className="text-[#1e4d9b]">•</span>
              <span>{renderInlineFormatting(trimmed.slice(2))}</span>
            </div>
          );
        }
        return <p key={i}>{renderInlineFormatting(trimmed)}</p>;
      })}
    </div>
  );
}

export function CopilotClient({
  canQuery,
  canApprove,
  initialSessionId,
  initialMessages,
  proposedActions,
}: Props) {
  const router = useRouter();
  const [sessionId, setSessionId] = useState<string | null>(initialSessionId);
  const [messages, setMessages] = useState(initialMessages);
  const [actions, setActions] = useState(proposedActions);
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendPrompt(text: string) {
    if (!text.trim()) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/copilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, prompt: text }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message ?? "Copilot query failed");
        return;
      }
      setSessionId(data.session.id);
      setMessages((prev) => [
        ...prev,
        { id: `u-${Date.now()}`, role: "USER", content: text },
        {
          id: data.message.id,
          role: "ASSISTANT",
          content: data.message.content,
        },
      ]);
      if (Array.isArray(data.proposedActions)) {
        setActions(data.proposedActions);
      }
      setPrompt("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function decideAction(actionId: string, decision: "APPROVE" | "REJECT") {
    setError(null);
    const res = await fetch("/api/copilot", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actionId, decision }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data?.error?.message ?? "Action update failed");
      return;
    }
    setActions((prev) =>
      prev.map((a) =>
        a.id === actionId
          ? { ...a, status: data.action?.status ?? a.status }
          : a,
      ),
    );
    router.refresh();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">AI Business Copilot</h1>
        <p className="mt-1 text-sm text-slate-600">
          Grounded in live ledger balances and approved Ethiopian legal sources. Financial mutations always require explicit human approval.
        </p>
      </div>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2 space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex flex-wrap gap-2">
            {SAMPLE_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={!canQuery || busy}
                onClick={() => sendPrompt(q)}
                className="rounded-full border border-[#1e4d9b]/30 bg-[#eef3fb] px-3 py-1 text-[11px] font-medium text-[#1e4d9b] hover:bg-[#dfe9f8]"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="max-h-[420px] space-y-3 overflow-y-auto rounded-lg bg-slate-50 p-4">
            {messages.length === 0 ? (
              <p className="text-xs text-slate-500">
                Ask any accounting, cash flow, expense, contractor payout, hiring affordability, or Ethiopian tax compliance question below.
              </p>
            ) : (
              messages.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-lg p-3.5 text-xs ${
                    m.role === "USER"
                      ? "ml-10 bg-[#1e4d9b] text-white"
                      : "mr-4 border border-slate-200 bg-white text-slate-700"
                  }`}
                >
                  {m.role === "USER" ? (
                    m.content
                  ) : (
                    <FormattedCopilotContent content={m.content} />
                  )}
                </div>
              ))
            )}
          </div>

          {canQuery ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendPrompt(prompt);
              }}
              className="flex gap-2"
            >
              <input
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Ask Business Copilot (e.g. 'We paid 27,000 ETB for office decoration...')..."
                className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-[#1e4d9b]"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-[#1e4d9b] px-4 py-2 text-sm font-semibold text-white hover:bg-[#163a76] disabled:opacity-50"
              >
                {busy ? "Analyzing..." : "Ask"}
              </button>
            </form>
          ) : null}
        </div>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 text-base font-semibold text-slate-900">
            Approval-Gated Proposals ({actions.length})
          </h2>
          {actions.length === 0 ? (
            <p className="text-xs text-slate-500">
              No pending AI proposals. Proposals appear here when the copilot suggests recording a payment or expense.
            </p>
          ) : (
            <div className="space-y-3">
              {actions.map((a) => (
                <div
                  key={a.id}
                  className="rounded-lg border border-slate-200 p-3 text-xs break-words"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1 font-semibold">
                    <span className="text-[#1e4d9b]">{a.actionType}</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                      {a.status}
                    </span>
                  </div>
                  <p className="mt-1.5 text-slate-700">{a.summary}</p>
                  {canApprove && a.status === "PENDING_APPROVAL" ? (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => decideAction(a.id, "APPROVE")}
                        className="rounded bg-emerald-700 px-2.5 py-1 font-semibold text-white hover:bg-emerald-800"
                      >
                        Approve & Execute
                      </button>
                      <button
                        type="button"
                        onClick={() => decideAction(a.id, "REJECT")}
                        className="rounded border border-slate-300 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Reject
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
