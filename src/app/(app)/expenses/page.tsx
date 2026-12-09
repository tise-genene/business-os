import { Receipt } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { requireServerActorContext } from "@/modules/identity/cookies";

export default async function ExpensesPage() {
  await requireServerActorContext();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Expenses & Payables</h1>
        <p className="mt-1 text-sm text-slate-600">
          Operating expenses, vendor bills, receipt storage, and cash disbursements.
        </p>
      </div>

      <EmptyState
        icon={Receipt}
        phaseLabel="Scheduled for Phase 2"
        title="No operating expenses recorded yet"
        description="Track office rent, staff salaries, utilities, and vendor obligations with private receipt storage and withholding tax checks where applicable."
      />
    </div>
  );
}
