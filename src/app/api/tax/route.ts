import { NextResponse } from "next/server";
import {
  parseApiContract,
  taxPatchRequestSchema,
  taxPostRequestSchema,
} from "@/lib/api-contracts";
import { withApiObservability } from "@/lib/http";
import { requireApiActorContext } from "@/modules/identity/request-context";
import {
  approveOrRejectTaxRule,
  calculateVerifiedTax,
  createTaxPeriod,
  createTaxRuleProposal,
  listRegulatoryAlerts,
  listTaxPeriods,
  listTaxRules,
} from "@/modules/tax/service";
import { evaluateWhtEligibility } from "@/modules/tax/wht-engine";

export const GET = withApiObservability("api/tax:GET", async () => {
  const ctx = await requireApiActorContext();
  const [rules, periods, alerts] = await Promise.all([
    listTaxRules(ctx),
    listTaxPeriods(ctx),
    listRegulatoryAlerts(ctx),
  ]);
  return NextResponse.json({ rules, periods, alerts });
});

export const POST = withApiObservability("api/tax:POST", async (request) => {
  const ctx = await requireApiActorContext();
  const body = parseApiContract(
    taxPostRequestSchema,
    await request.json(),
    "tax request",
  );

  switch (body.action) {
    case "createRule":
      return NextResponse.json(
        { rule: await createTaxRuleProposal(ctx, body) },
        { status: 201 },
      );
    case "createPeriod":
      return NextResponse.json(
        { period: await createTaxPeriod(ctx, body) },
        { status: 201 },
      );
    case "calculateTax":
      return NextResponse.json({
        calculation: await calculateVerifiedTax({
          amountEtb: String(body.amountEtb),
          taxCategory: body.taxCategory,
          taxpayerCategory: body.taxpayerCategory,
          asOfDate: body.asOfDate,
        }),
      });
    case "evaluateWht":
      return NextResponse.json({
        evaluation: await evaluateWhtEligibility({
          organizationId: ctx.organizationId,
          classification: body.classification,
          supplyType: body.supplyType,
          supplierStatus: body.supplierStatus,
          grossAmountEtb: String(body.grossAmountEtb),
          transactionDate: body.transactionDate,
          requireApprovedRules: body.requireApprovedRules,
        }),
      });
  }
});

export const PATCH = withApiObservability("api/tax:PATCH", async (request) => {
  const ctx = await requireApiActorContext();
  const body = parseApiContract(
    taxPatchRequestSchema,
    await request.json(),
    "tax rule decision",
  );
  const rule = await approveOrRejectTaxRule(ctx, body);
  return NextResponse.json({ rule });
});
