import { Wallet } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { requireServerActorContext } from "@/modules/identity/cookies";

export default async function ReceivablesPage() {
  await requireServerActorContext();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Payments & Receivables
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Customer invoices, ETB payment receipts with duplicate protection, and unearned vs. earned tuition tracking.
        </p>
      </div>

      <EmptyState
        icon={Wallet}
        phaseLabel="Scheduled for Phase 2"
        title="No customer invoices or ETB payments recorded"
        description="Payments received before lessons are delivered will post to Unearned Tuition Liability rather than immediate revenue, keeping cash collected distinct from earned income."
      />
    </div>
  );
}
