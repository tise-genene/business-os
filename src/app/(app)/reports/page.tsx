import { FileBarChart2 } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { requireServerActorContext } from "@/modules/identity/cookies";

export default async function ReportsPage() {
  await requireServerActorContext();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Financial Reports</h1>
        <p className="mt-1 text-sm text-slate-600">
          Profit & Loss, Balance Sheet, Cash Flow, and Ethiopian fiscal period summaries.
        </p>
      </div>

      <EmptyState
        icon={FileBarChart2}
        phaseLabel="Scheduled for Phase 3"
        title="Financial statements will render from posted ledger entries"
        description="Once the Phase 3 General Ledger is active, P&L, Balance Sheet, Trial Balance, and Cash Flow reports will compute directly from verified ETB journal lines."
      />
    </div>
  );
}
