import { GraduationCap } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { requireServerActorContext } from "@/modules/identity/cookies";

export default async function OperationsPage() {
  const actor = await requireServerActorContext();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Students & Tutoring Operations
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Students, guardians, tutoring arrangements, lesson schedules, and attendance verification for {actor.organizationName}.
        </p>
      </div>

      <EmptyState
        icon={GraduationCap}
        phaseLabel="Scheduled for Phase 2"
        title="No students or tutoring arrangements recorded yet"
        description="In Phase 2, this workspace will manage student enrollments, guardian billing contacts, tutor assignments, lesson schedules, and verified attendance used for revenue recognition."
      />
    </div>
  );
}
