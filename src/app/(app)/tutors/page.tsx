import { Users } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { requireServerActorContext } from "@/modules/identity/cookies";

export default async function TutorsPage() {
  const actor = await requireServerActorContext();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Tutors & Compensation
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Effective-dated commission policies, tutor compensation accruals, and payout batches for {actor.organizationName}.
        </p>
      </div>

      <EmptyState
        icon={Users}
        phaseLabel="Scheduled for Phase 2"
        title="No tutors or commission policies configured yet"
        description="Compensation rules and company commission splits will be stored as effective-dated policies (never hardcoded) and accrued strictly from verified completed lessons."
      />
    </div>
  );
}
