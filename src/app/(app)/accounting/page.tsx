import { BookOpen } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { requireServerActorContext } from "@/modules/identity/cookies";

export default async function AccountingPage() {
  await requireServerActorContext();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Accounting & Ledger</h1>
        <p className="mt-1 text-sm text-slate-600">
          Chart of Accounts, immutable double-entry journal postings, General Ledger, and Trial Balance.
        </p>
      </div>

      <EmptyState
        icon={BookOpen}
        phaseLabel="Scheduled for Phase 3"
        title="Double-entry ledger engine queued for Phase 3"
        description="Every posted journal entry will enforce exact ETB debit/credit balancing (DECIMAL 19,4), disallow silent edits or deletions, and require reversing entries for corrections."
      />
    </div>
  );
}
