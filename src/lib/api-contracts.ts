import {
  SupplierWhtStatus,
  TaxpayerCategory,
  TransactionClassification,
  WhtSupplyType,
} from "@prisma/client";
import { z } from "zod";
import { ValidationError } from "@/lib/errors";
import { createAccountSchema } from "@/modules/accounting/coa";
import { postJournalSchema, reverseJournalSchema } from "@/modules/accounting/journal";
import { copilotAskSchema, copilotDecisionSchema } from "@/modules/copilot/service";
import {
  createInvoiceSchema,
  payPayeeAccrualSchema,
  recordExpenseSchema,
  recordPaymentSchema,
} from "@/modules/finance/service";
import { ingestInboxSchema, postInboxItemSchema } from "@/modules/inbox/service";
import {
  completeDeliverySchema,
  createContractSchema,
  createCustomerSchema,
  createPayeeSchema,
  createPayoutPolicySchema,
  scheduleDeliverySchema,
} from "@/modules/operations/service";
import {
  approveTaxRuleSchema,
  createTaxPeriodSchema,
  createTaxRuleSchema,
} from "@/modules/tax/service";
import { createCatalogItemSchema } from "@/modules/catalog/service";
import { recordInventoryMovementSchema } from "@/modules/extensions/retail-inventory";
import {
  setTenantExtensionSchema,
  upsertOrganizationPolicySchema,
} from "@/modules/extensions/service";

export const apiErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
    fingerprint: z.string().min(1),
    requestId: z.string().min(1),
    message: z.string().min(1),
    userTitle: z.string().min(1),
    userMessage: z.string().min(1),
    hint: z.string().optional(),
    fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
    details: z.unknown().optional(),
  }),
});

export const accountingPostRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("createAccount") }).merge(createAccountSchema),
  z.object({ action: z.literal("postJournal") }).merge(postJournalSchema),
  z.object({ action: z.literal("reverseJournal") }).merge(reverseJournalSchema),
]);

export const financePostRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("issueInvoice") }).merge(createInvoiceSchema),
  z.object({ action: z.literal("recordPayment") }).merge(recordPaymentSchema),
  z.object({ action: z.literal("payAccrual") }).merge(payPayeeAccrualSchema),
  z.object({ action: z.literal("recordExpense") }).merge(recordExpenseSchema),
]);

export const inboxPostRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("ingest") }).merge(ingestInboxSchema),
  z.object({ action: z.literal("post") }).merge(postInboxItemSchema),
  z.object({
    action: z.literal("reconcile"),
    inboxId: z.string().min(1),
    matchedEntityType: z.enum(["PAYMENT", "EXPENSE"]),
    matchedEntityId: z.string().min(1),
  }),
  z.object({
    action: z.literal("ignore"),
    inboxId: z.string().min(1),
  }),
]);

export const taxPostRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("createRule") }).merge(createTaxRuleSchema),
  z.object({ action: z.literal("createPeriod") }).merge(createTaxPeriodSchema),
  z.object({
    action: z.literal("calculateTax"),
    amountEtb: z.union([z.string(), z.number()]).default("0"),
    taxCategory: z.string().trim().min(2).max(80).default("VAT"),
    taxpayerCategory: z
      .nativeEnum(TaxpayerCategory)
      .default(TaxpayerCategory.VAT_REGISTERED),
    asOfDate: z.coerce.date().default(() => new Date()),
  }),
  z.object({
    action: z.literal("evaluateWht"),
    classification: z
      .nativeEnum(TransactionClassification)
      .default(TransactionClassification.SUPPLIER_PAYMENT),
    supplyType: z.nativeEnum(WhtSupplyType).default(WhtSupplyType.SERVICES),
    supplierStatus: z
      .nativeEnum(SupplierWhtStatus)
      .default(SupplierWhtStatus.TIN_AND_LICENSE),
    grossAmountEtb: z.union([z.string(), z.number()]).default("0"),
    transactionDate: z.coerce.date().default(() => new Date()),
    requireApprovedRules: z.boolean().default(false),
  }),
]);

export const taxPatchRequestSchema = approveTaxRuleSchema;

export const operationsPostRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("createCustomer") }).merge(createCustomerSchema),
  z.object({ action: z.literal("createPayee") }).merge(createPayeeSchema),
  z.object({ action: z.literal("createPayoutPolicy") }).merge(createPayoutPolicySchema),
  z.object({ action: z.literal("createContract") }).merge(createContractSchema),
  z.object({ action: z.literal("scheduleDelivery") }).merge(scheduleDeliverySchema),
  z.object({ action: z.literal("completeDelivery") }).merge(completeDeliverySchema),
]);

export const copilotPostRequestSchema = copilotAskSchema;
export const copilotPatchRequestSchema = copilotDecisionSchema;

export const catalogPostRequestSchema = createCatalogItemSchema;

export const extensionsPostRequestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("setExtension") }).merge(setTenantExtensionSchema),
  z.object({ action: z.literal("upsertPolicy") }).merge(upsertOrganizationPolicySchema),
  z
    .object({ action: z.literal("recordInventoryMovement") })
    .merge(recordInventoryMovementSchema),
]);

export function parseApiContract<T extends z.ZodTypeAny>(
  schema: T,
  rawBody: unknown,
  label = "request payload",
): z.infer<T> {
  const parsed = schema.safeParse(rawBody);
  if (!parsed.success) {
    throw new ValidationError(`Invalid ${label}`, parsed.error.flatten());
  }
  return parsed.data;
}
