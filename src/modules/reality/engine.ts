import Decimal from "decimal.js";
import { prisma } from "@/lib/db";
import { toDecimal } from "@/lib/money";
import { getExecutiveMetrics } from "@/modules/finance/service";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";
import { runDataQualityMonitor } from "@/modules/quality/monitor";
import type { ExtensionKey, ExtensionRealitySlice, TenantTerminology } from "@/modules/extensions/registry";
import { getRetailInventoryRealitySlice } from "@/modules/extensions/retail-inventory";
import {
  getOrganizationPolicyValue,
  getTenantTerminology,
  listTenantExtensions,
} from "@/modules/extensions/service";

export interface BusinessRealitySnapshot {
  organizationId: string;
  organizationSlug: string;
  generatedAt: string;
  terminology: TenantTerminology;
  policies: {
    duplicateBlockConfidence: number;
    duplicateWindowHours: number;
    defaultAdvanceBilling: boolean;
    minimumCashReserveEtb: string;
  };
  coreFinance: Awaited<ReturnType<typeof getExecutiveMetrics>> & {
    spendableCashAboveReserveEtb: string;
  };
  dataQuality: Awaited<ReturnType<typeof runDataQualityMonitor>>;
  enabledExtensions: ExtensionKey[];
  extensionSlices: ExtensionRealitySlice[];
}

async function buildDeliveryExtensionSlice(
  ctx: ActorContext,
  extensionKey: "ext.education" | "ext.professional_services",
  label: string,
): Promise<ExtensionRealitySlice> {
  const [contractsCount, completedCount, openAccruals] = await Promise.all([
    prisma.contract.count({
      where: { organizationId: ctx.organizationId, status: "ACTIVE" },
    }),
    prisma.deliveryRecord.count({
      where: { organizationId: ctx.organizationId, status: "COMPLETED" },
    }),
    prisma.payeeAccrual.aggregate({
      where: { organizationId: ctx.organizationId, status: "ACCRUED" },
      _sum: { payableEtb: true, companyMarginEtb: true },
    }),
  ]);

  const accruedPayable = toDecimal(openAccruals._sum.payableEtb ?? 0);
  const marginEarned = toDecimal(openAccruals._sum.companyMarginEtb ?? 0);

  return {
    extensionKey,
    label,
    summaryMetrics: {
      activeContracts: contractsCount,
      completedDeliveries: completedCount,
      openPayablesEtb: accruedPayable.toFixed(2),
      cumulativeMarginEtb: marginEarned.toFixed(2),
    },
    highlights: [
      `${label}: ${contractsCount} active contract(s), ${completedCount} completed delivery event(s), open accrued payouts ETB ${accruedPayable.toFixed(2)}.`,
    ],
    citations: [
      {
        label: `${label} Operational Ledger`,
        reference: `Org ${ctx.organizationSlug}`,
      },
    ],
  };
}

/**
 * Federated Business Reality Engine:
 * Combines Universal Core financial position, tenant-configured policies & terminology,
 * continuous data quality monitoring, and reality slices strictly from enabled extensions.
 */
export async function getBusinessRealitySnapshot(
  ctx: ActorContext,
): Promise<BusinessRealitySnapshot> {
  assertPermission(ctx, PERMISSIONS.ORG_READ);

  const [
    coreFinance,
    dataQuality,
    terminology,
    extensions,
    duplicateBlockConfidence,
    duplicateWindowHours,
    defaultAdvanceBilling,
    minimumCashReserveRaw,
  ] = await Promise.all([
    getExecutiveMetrics(ctx),
    runDataQualityMonitor(ctx),
    getTenantTerminology(ctx.organizationId),
    listTenantExtensions(ctx),
    getOrganizationPolicyValue<number>(
      ctx.organizationId,
      "finance.duplicate_block_confidence",
      0.8,
    ),
    getOrganizationPolicyValue<number>(
      ctx.organizationId,
      "finance.duplicate_window_hours",
      48,
    ),
    getOrganizationPolicyValue<boolean>(
      ctx.organizationId,
      "finance.default_advance_billing",
      true,
    ),
    getOrganizationPolicyValue<string | number>(
      ctx.organizationId,
      "finance.minimum_cash_reserve_etb",
      "0.00",
    ),
  ]);

  const minReserve = toDecimal(minimumCashReserveRaw ?? 0);
  const spendableAboveReserve = toDecimal(coreFinance.trueSpendableCashEtb).minus(
    minReserve,
  );

  const enabledExtensions = extensions
    .filter((e) => e.isEnabled)
    .map((e) => e.key);

  const extensionSlices: ExtensionRealitySlice[] = [];
  for (const key of enabledExtensions) {
    if (key === "ext.retail_inventory") {
      extensionSlices.push(await getRetailInventoryRealitySlice(ctx));
    } else if (key === "ext.education") {
      extensionSlices.push(
        await buildDeliveryExtensionSlice(
          ctx,
          "ext.education",
          "Education & Tutoring Operations",
        ),
      );
    } else if (key === "ext.professional_services") {
      extensionSlices.push(
        await buildDeliveryExtensionSlice(
          ctx,
          "ext.professional_services",
          "Professional Services & Agency Delivery",
        ),
      );
    }
  }

  return {
    organizationId: ctx.organizationId,
    organizationSlug: ctx.organizationSlug,
    generatedAt: new Date().toISOString(),
    terminology,
    policies: {
      duplicateBlockConfidence: Number(duplicateBlockConfidence),
      duplicateWindowHours: Number(duplicateWindowHours),
      defaultAdvanceBilling: Boolean(defaultAdvanceBilling),
      minimumCashReserveEtb: minReserve.toFixed(2),
    },
    coreFinance: {
      ...coreFinance,
      spendableCashAboveReserveEtb: new Decimal(spendableAboveReserve).toFixed(2),
    },
    dataQuality,
    enabledExtensions,
    extensionSlices,
  };
}
