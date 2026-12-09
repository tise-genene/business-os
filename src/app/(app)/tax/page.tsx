import { Scale } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { prisma } from "@/lib/db";
import { requireServerActorContext } from "@/modules/identity/cookies";

export default async function TaxPage() {
  const actor = await requireServerActorContext();
  const org = await prisma.organization.findUnique({
    where: { id: actor.organizationId },
    select: { taxpayerCategory: true, tinNumber: true },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Tax & Compliance</h1>
        <p className="mt-1 text-sm text-slate-600">
          Taxpayer Category:{" "}
          <span className="font-semibold text-slate-800">
            {org?.taxpayerCategory ?? "UNSPECIFIED"}
          </span>{" "}
          · TIN:{" "}
          <span className="font-semibold text-slate-800">
            {org?.tinNumber ?? "Not configured"}
          </span>
        </p>
      </div>

      <EmptyState
        icon={Scale}
        phaseLabel="Scheduled for Phase 4"
        title="No approved Ethiopian tax rules activated yet"
        description="Tax calculation rules are never hardcoded. Rules activate only after official documents pass human verification in the Regulatory Intelligence workspace."
        actionHref="/regulatory"
        actionLabel="Open Regulatory Intelligence"
      />
    </div>
  );
}
