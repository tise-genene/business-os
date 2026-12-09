import { prisma } from "@/lib/db";
import { requireServerActorContext } from "@/modules/identity/cookies";
import { hasPermission, PERMISSIONS } from "@/modules/identity/permissions";
import { listTaxPeriods, listTaxRules } from "@/modules/tax/service";
import { TaxClient } from "./tax-client";

export default async function TaxPage() {
  const actor = await requireServerActorContext();
  const canReview = hasPermission(actor.permissions, PERMISSIONS.REGULATORY_REVIEW);
  const canApprove = hasPermission(actor.permissions, PERMISSIONS.REGULATORY_APPROVE);

  const [org, rules, periods, approvedDocs] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: actor.organizationId },
      select: { taxpayerCategory: true, tinNumber: true },
    }),
    listTaxRules(actor).catch(() => []),
    listTaxPeriods(actor).catch(() => []),
    prisma.regulatoryDocument.findMany({
      where: { reviewStatus: "APPROVED" },
      select: { id: true, title: true, documentIdentifier: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return (
    <TaxClient
      canReview={canReview}
      canApprove={canApprove}
      taxpayerCategory={org?.taxpayerCategory ?? "UNSPECIFIED"}
      tinNumber={org?.tinNumber ?? "Not configured"}
      approvedDocs={approvedDocs}
      rules={rules.map((r) => ({
        id: r.id,
        ruleCode: r.ruleCode,
        name: r.name,
        taxCategory: r.taxCategory,
        taxpayerCategory: r.taxpayerCategory,
        transactionScope: r.transactionScope,
        ratePercent: r.ratePercent?.toString() ?? null,
        thresholdEtb: r.thresholdEtb?.toString() ?? null,
        thresholdOperator: r.thresholdOperator,
        legalInterpretationStatus: r.legalInterpretationStatus,
        boundaryNote: r.boundaryNote ?? null,
        effectiveFrom: r.effectiveFrom.toISOString().slice(0, 10),
        effectiveTo: r.effectiveTo ? r.effectiveTo.toISOString().slice(0, 10) : null,
        approvalStatus: r.approvalStatus,
        documentTitle: r.document.title,
        documentIdentifier: r.document.documentIdentifier ?? null,
        articleNumber: r.provision?.articleNumber ?? null,
      }))}
      periods={periods.map((p) => ({
        id: p.id,
        taxCategory: p.taxCategory,
        periodLabel: p.periodLabel,
        ethiopianPeriodLabel: p.ethiopianPeriodLabel ?? "",
        filingDueDate: p.filingDueDate.toISOString().slice(0, 10),
        status: p.status,
      }))}
    />
  );
}
