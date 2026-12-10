import { IndustryType } from "@prisma/client";
import { z } from "zod";

export const EXTENSION_KEYS = [
  "ext.education",
  "ext.retail_inventory",
  "ext.professional_services",
] as const;

export type ExtensionKey = (typeof EXTENSION_KEYS)[number];

export interface TenantTerminology {
  customersLabel: string;
  payeesLabel: string;
  deliveryLabel: string;
  accruedPayablesLabel: string;
  payoutClassificationLabel: string;
}

export const NEUTRAL_DEFAULT_TERMINOLOGY: TenantTerminology = {
  customersLabel: "Customers",
  payeesLabel: "Team & Contractors",
  deliveryLabel: "Contracts & Delivery",
  accruedPayablesLabel: "Staff & Contractor Payables",
  payoutClassificationLabel: "Contractor / Staff Payout",
};

export interface ExtensionRealitySlice {
  extensionKey: ExtensionKey;
  label: string;
  summaryMetrics: Record<string, string | number>;
  highlights: string[];
  citations: Array<{ label: string; reference: string }>;
}

export interface ExtensionCatalogEntry {
  key: ExtensionKey;
  name: string;
  description: string;
  targetIndustries: IndustryType[];
  defaultConfig: Record<string, unknown>;
  configSchema: z.ZodType<Record<string, unknown>>;
  defaultTerminology: Partial<TenantTerminology>;
}

export const EXTENSION_CATALOG: Record<ExtensionKey, ExtensionCatalogEntry> = {
  "ext.education": {
    key: "ext.education",
    name: "Education & Tutoring Operations",
    description:
      "Configures student/guardian customer framing, tutor/instructor compensation language, and session-based delivery workflows.",
    targetIndustries: [IndustryType.EDUCATION_SERVICES],
    defaultConfig: { trackGuardianLinks: true, sessionBasedDelivery: true },
    configSchema: z
      .object({
        trackGuardianLinks: z.boolean().default(true),
        sessionBasedDelivery: z.boolean().default(true),
      })
      .passthrough(),
    defaultTerminology: {
      customersLabel: "Students & Guardians",
      payeesLabel: "Tutors & Instructors",
      deliveryLabel: "Tutoring Arrangements & Sessions",
      accruedPayablesLabel: "Tutor & Instructor Payables",
      payoutClassificationLabel: "Tutor / Contractor Payout",
    },
  },
  "ext.retail_inventory": {
    key: "ext.retail_inventory",
    name: "Retail & Inventory Stock Ledger",
    description:
      "Tracks physical goods SKUs, purchase receipts, sales stock issues, and weighted COGS posting into Core General Ledger.",
    targetIndustries: [IndustryType.TRADING_RETAIL, IndustryType.MANUFACTURING],
    defaultConfig: { blockNegativeStock: true, defaultValuationMethod: "AVERAGE" },
    configSchema: z
      .object({
        blockNegativeStock: z.boolean().default(true),
        defaultValuationMethod: z.enum(["AVERAGE"]).default("AVERAGE"),
      })
      .passthrough(),
    defaultTerminology: {
      customersLabel: "Buyers & Accounts",
      payeesLabel: "Sales Staff & Suppliers",
      deliveryLabel: "Catalog & Stock Fulfillment",
      accruedPayablesLabel: "Staff & Commission Payables",
      payoutClassificationLabel: "Commission / Supplier Payout",
    },
  },
  "ext.professional_services": {
    key: "ext.professional_services",
    name: "Professional Services & Agency Delivery",
    description:
      "Tailors engagement contracts, milestone/retainer fulfillment, and consultant compensation workflows.",
    targetIndustries: [IndustryType.CONSULTING_AGENCY, IndustryType.TECHNOLOGY_SAAS],
    defaultConfig: { milestoneTracking: true },
    configSchema: z
      .object({
        milestoneTracking: z.boolean().default(true),
      })
      .passthrough(),
    defaultTerminology: {
      customersLabel: "Clients & Accounts",
      payeesLabel: "Consultants & Staff",
      deliveryLabel: "Engagements & Deliverables",
      accruedPayablesLabel: "Consultant & Staff Payables",
      payoutClassificationLabel: "Consultant / Contractor Payout",
    },
  },
};

export function defaultExtensionsForIndustry(industry: IndustryType): ExtensionKey[] {
  const keys: ExtensionKey[] = [];
  for (const ext of Object.values(EXTENSION_CATALOG)) {
    if (ext.targetIndustries.includes(industry)) {
      keys.push(ext.key);
    }
  }
  return keys;
}

export const POLICY_KEYS = [
  "finance.duplicate_block_confidence",
  "finance.duplicate_window_hours",
  "finance.default_advance_billing",
  "finance.minimum_cash_reserve_etb",
  "terminology.labels",
] as const;

export type PolicyKey = (typeof POLICY_KEYS)[number];

export const POLICY_SCHEMAS: Record<PolicyKey, z.ZodTypeAny> = {
  "finance.duplicate_block_confidence": z.number().min(0.5).max(0.99),
  "finance.duplicate_window_hours": z.number().int().min(1).max(720),
  "finance.default_advance_billing": z.boolean(),
  "finance.minimum_cash_reserve_etb": z.union([z.string(), z.number()]),
  "terminology.labels": z
    .object({
      customersLabel: z.string().trim().min(2).max(60).optional(),
      payeesLabel: z.string().trim().min(2).max(60).optional(),
      deliveryLabel: z.string().trim().min(2).max(60).optional(),
      accruedPayablesLabel: z.string().trim().min(2).max(60).optional(),
      payoutClassificationLabel: z.string().trim().min(2).max(60).optional(),
    })
    .strict(),
};
