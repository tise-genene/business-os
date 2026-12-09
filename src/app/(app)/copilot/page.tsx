import { Bot } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { requireServerActorContext } from "@/modules/identity/cookies";

export default async function CopilotPage() {
  await requireServerActorContext();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">AI Business Copilot</h1>
        <p className="mt-1 text-sm text-slate-600">
          Source-grounded financial Q&A and human-approved operational proposals.
        </p>
      </div>

      <EmptyState
        icon={Bot}
        phaseLabel="Scheduled for Phase 5"
        title="AI Copilot awaits Phase 2–4 deterministic services"
        description="The copilot uses read-only tools by default, deterministic server-side accounting calculations, legal citations from approved regulatory documents, and explicit human approval before any mutation."
      />
    </div>
  );
}
