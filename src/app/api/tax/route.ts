import {
  SupplierWhtStatus,
  TaxpayerCategory,
  TransactionClassification,
  WhtSupplyType,
} from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { ValidationError } from "@/lib/errors";
import { handleRouteError } from "@/lib/http";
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

export async function GET() {
  try {
    const ctx = await requireApiActorContext();
    const [rules, periods, alerts] = await Promise.all([
      listTaxRules(ctx),
      listTaxPeriods(ctx),
      listRegulatoryAlerts(ctx),
    ]);
    return NextResponse.json({ rules, periods, alerts });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    const body = await request.json();
    const { action, ...payload } = body as { action?: string; [k: string]: unknown };

    switch (action) {
      case "createRule":
        return NextResponse.json(
          { rule: await createTaxRuleProposal(ctx, payload as never) },
          { status: 201 },
        );
      case "createPeriod":
        return NextResponse.json(
          { period: await createTaxPeriod(ctx, payload as never) },
          { status: 201 },
        );
      case "calculateTax":
        return NextResponse.json({
          calculation: await calculateVerifiedTax({
            amountEtb: String(payload.amountEtb ?? "0"),
            taxCategory: String(payload.taxCategory ?? "VAT"),
            taxpayerCategory: (payload.taxpayerCategory ??
              "VAT_REGISTERED") as TaxpayerCategory,
            asOfDate: new Date(String(payload.asOfDate ?? new Date().toISOString())),
          }),
        });
      case "evaluateWht":
        return NextResponse.json({
          evaluation: await evaluateWhtEligibility({
            organizationId: ctx.organizationId,
            classification: (payload.classification ??
              TransactionClassification.SUPPLIER_PAYMENT) as TransactionClassification,
            supplyType: (payload.supplyType ?? WhtSupplyType.SERVICES) as WhtSupplyType,
            supplierStatus: (payload.supplierStatus ??
              SupplierWhtStatus.TIN_AND_LICENSE) as SupplierWhtStatus,
            grossAmountEtb: String(payload.grossAmountEtb ?? "0"),
            transactionDate: new Date(
              String(payload.transactionDate ?? new Date().toISOString()),
            ),
            requireApprovedRules: Boolean(payload.requireApprovedRules ?? false),
          }),
        });
      default:
        throw new ValidationError("Unknown tax action");
    }
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    const body = await request.json();
    const rule = await approveOrRejectTaxRule(ctx, body);
    return NextResponse.json({ rule });
  } catch (err) {
    return handleRouteError(err);
  }
}
