import {
  LegalInterpretationStatus,
  ReviewStatus,
  SupplierWhtStatus,
  TaxTransactionScope,
  ThresholdOperator,
  TransactionClassification,
  WhtSupplyType,
} from "@prisma/client";
import Decimal from "decimal.js";
import { prisma } from "@/lib/db";
import { divMoney, mulMoney, roundEtb, toDecimal } from "@/lib/money";

export interface WhtEvaluationInput {
  organizationId: string;
  classification: TransactionClassification;
  supplyType: WhtSupplyType;
  supplierStatus: SupplierWhtStatus;
  grossAmountEtb: Decimal.Value;
  transactionDate: Date;
  requireApprovedRules?: boolean;
}

export interface WhtRuleEvaluationResult {
  eligible: boolean;
  reason: string;
  ruleId: string | null;
  ruleCode: string | null;
  ruleName: string | null;
  ruleApprovalStatus: ReviewStatus | "NONE";
  legalDocumentId: string | null;
  documentIdentifier: string | null;
  documentTitle: string | null;
  articleNumber: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  ratePercent: string;
  whtAmountEtb: string;
  alternativeNoTinRatePercent: string | null;
  alternativeNoTinWhtEtb: string | null;
  requiresProfessionalReview: boolean;
  legalInterpretationStatus: LegalInterpretationStatus | null;
  boundaryWarnings: string[];
}

const NON_WHT_CLASSIFICATIONS = new Set<TransactionClassification>([
  TransactionClassification.CUSTOMER_RECEIPT,
  TransactionClassification.INTERNAL_TRANSFER,
  TransactionClassification.LOAN_PROCEEDS,
  TransactionClassification.LOAN_REPAYMENT,
  TransactionClassification.OWNER_CONTRIBUTION,
  TransactionClassification.OWNER_WITHDRAWAL,
  TransactionClassification.CUSTOMER_REFUND,
  TransactionClassification.SUPPLIER_REFUND,
  TransactionClassification.PAYROLL,
  TransactionClassification.BANK_CHARGE,
]);

function compareThreshold(
  amount: Decimal,
  threshold: Decimal,
  operator: ThresholdOperator,
): boolean {
  return operator === ThresholdOperator.GTE
    ? amount.gte(threshold)
    : amount.gt(threshold);
}

/**
 * Evaluates Ethiopian Domestic Withholding Tax purely from versioned TaxRule records
 * in PostgreSQL (zero hardcoded rates or thresholds).
 */
export async function evaluateWhtEligibility(
  input: WhtEvaluationInput,
): Promise<WhtRuleEvaluationResult> {
  const amount = toDecimal(input.grossAmountEtb);
  const boundaryWarnings: string[] = [];

  if (
    NON_WHT_CLASSIFICATIONS.has(input.classification) ||
    input.supplyType === WhtSupplyType.EXEMPT_NON_WHT
  ) {
    return {
      eligible: false,
      reason: `Transaction classification '${input.classification}' (${input.supplyType}) does not attract domestic withholding tax.`,
      ruleId: null,
      ruleCode: null,
      ruleName: null,
      ruleApprovalStatus: "NONE",
      legalDocumentId: null,
      documentIdentifier: null,
      documentTitle: null,
      articleNumber: null,
      effectiveFrom: null,
      effectiveTo: null,
      ratePercent: "0.00",
      whtAmountEtb: "0.00",
      alternativeNoTinRatePercent: null,
      alternativeNoTinWhtEtb: null,
      requiresProfessionalReview: false,
      legalInterpretationStatus: null,
      boundaryWarnings: [],
    };
  }

  if (input.classification === TransactionClassification.UNCERTAIN) {
    return {
      eligible: false,
      reason: "Classification is UNCERTAIN. Confirm transaction type before evaluating WHT.",
      ruleId: null,
      ruleCode: null,
      ruleName: null,
      ruleApprovalStatus: "NONE",
      legalDocumentId: null,
      documentIdentifier: null,
      documentTitle: null,
      articleNumber: null,
      effectiveFrom: null,
      effectiveTo: null,
      ratePercent: "0.00",
      whtAmountEtb: "0.00",
      alternativeNoTinRatePercent: null,
      alternativeNoTinWhtEtb: null,
      requiresProfessionalReview: true,
      legalInterpretationStatus: LegalInterpretationStatus.UNRESOLVED_PROFESSIONAL_REVIEW,
      boundaryWarnings: [
        "Uncertain classification: confirm whether transaction is goods, services, transfer, loan, or payroll.",
      ],
    };
  }

  const org = await prisma.organization.findUnique({
    where: { id: input.organizationId },
    select: { isWithholdingAgent: true, legalEntityType: true },
  });

  if (!org?.isWithholdingAgent) {
    return {
      eligible: false,
      reason: `Organization (${org?.legalEntityType ?? "UNKNOWN"}) is not designated as a withholding agent.`,
      ruleId: null,
      ruleCode: null,
      ruleName: null,
      ruleApprovalStatus: "NONE",
      legalDocumentId: null,
      documentIdentifier: null,
      documentTitle: null,
      articleNumber: null,
      effectiveFrom: null,
      effectiveTo: null,
      ratePercent: "0.00",
      whtAmountEtb: "0.00",
      alternativeNoTinRatePercent: null,
      alternativeNoTinWhtEtb: null,
      requiresProfessionalReview: false,
      legalInterpretationStatus: null,
      boundaryWarnings: [],
    };
  }

  if (input.supplierStatus === SupplierWhtStatus.EXEMPT_MICRO_OR_GOV) {
    return {
      eligible: false,
      reason:
        "Supplier documented as exempt (micro-enterprise, government body, or directive-exempt entity).",
      ruleId: null,
      ruleCode: null,
      ruleName: null,
      ruleApprovalStatus: "NONE",
      legalDocumentId: null,
      documentIdentifier: null,
      documentTitle: null,
      articleNumber: null,
      effectiveFrom: null,
      effectiveTo: null,
      ratePercent: "0.00",
      whtAmountEtb: "0.00",
      alternativeNoTinRatePercent: null,
      alternativeNoTinWhtEtb: null,
      requiresProfessionalReview: false,
      legalInterpretationStatus: null,
      boundaryWarnings: [],
    };
  }

  const targetScope =
    input.supplyType === WhtSupplyType.GOODS
      ? TaxTransactionScope.GOODS
      : TaxTransactionScope.SERVICES;

  const candidateRules = await prisma.taxRule.findMany({
    where: {
      taxCategory: "WITHHOLDING_TAX",
      transactionScope: { in: [targetScope, TaxTransactionScope.ANY] },
      effectiveFrom: { lte: input.transactionDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: input.transactionDate } }],
      ...(input.requireApprovedRules
        ? {
            approvalStatus: ReviewStatus.APPROVED,
            document: { reviewStatus: ReviewStatus.APPROVED },
          }
        : {
            approvalStatus: { in: [ReviewStatus.APPROVED, ReviewStatus.PENDING] },
          }),
    },
    include: {
      document: {
        select: { id: true, title: true, documentIdentifier: true },
      },
      provision: { select: { articleNumber: true } },
    },
    orderBy: [{ approvalStatus: "asc" }, { effectiveFrom: "desc" }],
  });

  if (candidateRules.length === 0) {
    return {
      eligible: false,
      reason: `No versioned WHT TaxRule found in database for ${targetScope} on ${input.transactionDate.toISOString().slice(0, 10)}.`,
      ruleId: null,
      ruleCode: null,
      ruleName: null,
      ruleApprovalStatus: "NONE",
      legalDocumentId: null,
      documentIdentifier: null,
      documentTitle: null,
      articleNumber: null,
      effectiveFrom: null,
      effectiveTo: null,
      ratePercent: "0.00",
      whtAmountEtb: "0.00",
      alternativeNoTinRatePercent: null,
      alternativeNoTinWhtEtb: null,
      requiresProfessionalReview: true,
      legalInterpretationStatus: LegalInterpretationStatus.UNRESOLVED_PROFESSIONAL_REVIEW,
      boundaryWarnings: [
        "No active or pending WHT rule in Tax Knowledge Base for this date.",
      ],
    };
  }

  const tinRule =
    candidateRules.find((r) => r.requiresSupplierTin === true) ?? candidateRules[0]!;
  const noTinRule = candidateRules.find((r) => r.requiresSupplierTin === false) ?? null;

  const activeRule =
    input.supplierStatus === SupplierWhtStatus.NO_TIN_OR_LICENSE && noTinRule
      ? noTinRule
      : tinRule;

  const threshold = toDecimal(activeRule.thresholdEtb ?? 0);
  const thresholdMet = compareThreshold(
    amount,
    threshold,
    activeRule.thresholdOperator,
  );

  const txIso = input.transactionDate.toISOString().slice(0, 10);
  if (txIso >= "2025-07-07" && txIso <= "2025-07-31") {
    boundaryWarnings.push(
      "Transaction falls in the July 7–31, 2025 transition period between Proc. 1395/2025 enactment (July 7, 2025) and administrative commencement (August 1, 2025). Confirm with tax advisor.",
    );
  }

  const isExactServiceBoundary =
    targetScope === TaxTransactionScope.SERVICES &&
    activeRule.thresholdOperator === ThresholdOperator.GT &&
    amount.equals(threshold) &&
    threshold.equals(new Decimal("10000"));

  if (isExactServiceBoundary) {
    boundaryWarnings.push(
      "Exact ETB 10,000.00 service boundary: statutory summaries vary between 'more than ETB 10,000' (>) and 'involving ETB 10,000' (>=). Marked for professional review.",
    );
  }

  if (activeRule.approvalStatus !== ReviewStatus.APPROVED) {
    boundaryWarnings.push(
      `Rule '${activeRule.ruleCode}' is currently ${activeRule.approvalStatus} human review in /tax.`,
    );
  }

  if (
    activeRule.legalInterpretationStatus ===
      LegalInterpretationStatus.UNRESOLVED_PROFESSIONAL_REVIEW &&
    activeRule.boundaryNote
  ) {
    boundaryWarnings.push(activeRule.boundaryNote);
  }

  if (!thresholdMet) {
    const noTinBelowThresholdNote =
      input.supplierStatus === SupplierWhtStatus.NO_TIN_OR_LICENSE
        ? " Note: confirm with tax advisor whether 30% non-TIN penalty applies even below threshold."
        : "";

    return {
      eligible: false,
      reason:
        `Amount ${amount.toFixed(2)} ETB does not exceed the ${activeRule.thresholdOperator === "GT" ? ">" : ">="} ETB ${threshold.toFixed(2)} ${targetScope.toLowerCase()} threshold under ${activeRule.document.documentIdentifier ?? activeRule.document.title}.${noTinBelowThresholdNote}`,
      ruleId: activeRule.id,
      ruleCode: activeRule.ruleCode,
      ruleName: activeRule.name,
      ruleApprovalStatus: activeRule.approvalStatus,
      legalDocumentId: activeRule.document.id,
      documentIdentifier: activeRule.document.documentIdentifier,
      documentTitle: activeRule.document.title,
      articleNumber: activeRule.provision?.articleNumber ?? null,
      effectiveFrom: activeRule.effectiveFrom.toISOString().slice(0, 10),
      effectiveTo: activeRule.effectiveTo
        ? activeRule.effectiveTo.toISOString().slice(0, 10)
        : null,
      ratePercent: "0.00",
      whtAmountEtb: "0.00",
      alternativeNoTinRatePercent: null,
      alternativeNoTinWhtEtb: null,
      requiresProfessionalReview:
        isExactServiceBoundary ||
        input.supplierStatus === SupplierWhtStatus.NO_TIN_OR_LICENSE ||
        activeRule.approvalStatus !== ReviewStatus.APPROVED,
      legalInterpretationStatus: isExactServiceBoundary
        ? LegalInterpretationStatus.UNRESOLVED_PROFESSIONAL_REVIEW
        : activeRule.legalInterpretationStatus,
      boundaryWarnings,
    };
  }

  const rate = toDecimal(activeRule.ratePercent ?? 0);
  const whtAmount = roundEtb(divMoney(mulMoney(amount, rate), 100));

  let altRate: string | null = null;
  let altAmount: string | null = null;
  if (
    input.supplierStatus === SupplierWhtStatus.UNKNOWN &&
    noTinRule &&
    compareThreshold(
      amount,
      toDecimal(noTinRule.thresholdEtb ?? 0),
      noTinRule.thresholdOperator,
    )
  ) {
    const nr = toDecimal(noTinRule.ratePercent ?? 0);
    altRate = nr.toFixed(2);
    altAmount = roundEtb(divMoney(mulMoney(amount, nr), 100)).toFixed(2);
  }

  const requiresReview =
    activeRule.approvalStatus !== ReviewStatus.APPROVED ||
    activeRule.legalInterpretationStatus ===
      LegalInterpretationStatus.UNRESOLVED_PROFESSIONAL_REVIEW ||
    input.supplierStatus === SupplierWhtStatus.UNKNOWN ||
    boundaryWarnings.length > 0;

  return {
    eligible: true,
    reason:
      `Eligible under ${activeRule.document.documentIdentifier ?? activeRule.document.title} ` +
      `(${targetScope} ${activeRule.thresholdOperator === "GT" ? ">" : ">="} ETB ${threshold.toFixed(2)}). ` +
      `Rate: ${rate.toFixed(2)}% = ETB ${whtAmount.toFixed(2)}.`,
    ruleId: activeRule.id,
    ruleCode: activeRule.ruleCode,
    ruleName: activeRule.name,
    ruleApprovalStatus: activeRule.approvalStatus,
    legalDocumentId: activeRule.document.id,
    documentIdentifier: activeRule.document.documentIdentifier,
    documentTitle: activeRule.document.title,
    articleNumber: activeRule.provision?.articleNumber ?? null,
    effectiveFrom: activeRule.effectiveFrom.toISOString().slice(0, 10),
    effectiveTo: activeRule.effectiveTo
      ? activeRule.effectiveTo.toISOString().slice(0, 10)
      : null,
    ratePercent: rate.toFixed(2),
    whtAmountEtb: whtAmount.toFixed(2),
    alternativeNoTinRatePercent: altRate,
    alternativeNoTinWhtEtb: altAmount,
    requiresProfessionalReview: requiresReview,
    legalInterpretationStatus: activeRule.legalInterpretationStatus,
    boundaryWarnings,
  };
}
