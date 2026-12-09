import {
  AuthorityLevel,
  Jurisdiction,
  LegalInterpretationStatus,
  RegulatoryClassification,
  RegulatorySourceType,
  ReviewStatus,
  SourceVerificationStatus,
  TaxCalculationMethod,
  TaxTransactionScope,
  TaxpayerCategory,
  ThresholdOperator,
} from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";
import { sha256Hex } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import {
  compareEvalScorecards,
  runCopilotEvaluationSuite,
} from "@/modules/copilot/evals";
import { loginUser, registerUser, resolveSession } from "@/modules/identity/auth";
import { addMemberToOrganization, createOrganization } from "@/modules/identity/organization";
import { resetTestDatabase } from "./helpers";

describe("AI Copilot Versioned Evaluation & Regression Infrastructure", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("passes grounded facts, tax law citations, ambiguity disclosure, and RBAC refusal checks cleanly and detects regressions", async () => {
    const owner = await registerUser({
      email: "eval-owner@company.et",
      password: "Password123!",
      fullName: "Eval Owner",
    });
    const org = await createOrganization(
      owner.user.id,
      { name: "Eval Ledger PLC", slug: "eval-ledger" },
      { sessionId: owner.sessionId },
    );
    const ownerCtx = (await resolveSession(owner.sessionToken))!.actorContext!;

    await registerUser({
      email: "eval-ops@company.et",
      password: "Password123!",
      fullName: "Ops Staff",
    });
    const opsRole = org.roles.find((r) => r.key === "OPERATIONS_COORDINATOR")!;
    await addMemberToOrganization(ownerCtx, {
      email: "eval-ops@company.et",
      roleId: opsRole.id,
    });
    const opsLogin = await loginUser({
      email: "eval-ops@company.et",
      password: "Password123!",
    });
    const unauthCtx = (await resolveSession(opsLogin.sessionToken))!.actorContext!;

    const seedWhtRulesFn = async () => {
      const existing = await prisma.taxRule.findFirst({
        where: { ruleCode: "ET_WHT_SERVICES_TIN_EVAL" },
      });
      if (existing) return;

      const src = await prisma.regulatorySource.create({
        data: {
          name: "MoR Eval Registry",
          organizationName: "Ministry of Revenue",
          sourceType: RegulatorySourceType.LEGAL_REPOSITORY,
          jurisdiction: Jurisdiction.FEDERAL,
          topics: ["WITHHOLDING_TAX"],
          authorityLevel: AuthorityLevel.PRIMARY_LEGISLATION,
          verificationStatus: SourceVerificationStatus.VERIFIED,
          verifiedByUserId: owner.user.id,
          verifiedAt: new Date("2025-07-07"),
        },
      });
      const doc = await prisma.regulatoryDocument.create({
        data: {
          sourceId: src.id,
          documentIdentifier: "Proc. No. 1395/2025",
          title: "Income Tax (Amendment) Proclamation No. 1395/2025",
          documentType: RegulatoryClassification.AMENDMENT,
          jurisdiction: Jurisdiction.FEDERAL,
          taxCategory: "WITHHOLDING_TAX",
          effectiveDate: new Date("2025-07-07"),
          contentHash: sha256Hex("eval-1395"),
          reviewStatus: ReviewStatus.APPROVED,
          reviewedByUserId: owner.user.id,
          reviewedAt: new Date("2025-07-07"),
        },
      });
      await prisma.taxRule.createMany({
        data: [
          {
            documentId: doc.id,
            ruleCode: "ET_WHT_SERVICES_TIN_EVAL",
            name: "Domestic Services WHT (3%, > ETB 10,000)",
            taxCategory: "WITHHOLDING_TAX",
            taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
            transactionScope: TaxTransactionScope.SERVICES,
            calculationMethod: TaxCalculationMethod.PERCENTAGE,
            ratePercent: "3.0000",
            thresholdEtb: "10000.0000",
            thresholdOperator: ThresholdOperator.GT,
            requiresSupplierTin: true,
            withholdingAgentOnly: true,
            legalInterpretationStatus:
              LegalInterpretationStatus.UNRESOLVED_PROFESSIONAL_REVIEW,
            boundaryNote: "Exact ETB 10,000.00 requires professional tax review.",
            effectiveFrom: new Date("2025-07-07"),
            approvalStatus: ReviewStatus.APPROVED,
            approvedByUserId: owner.user.id,
            approvedAt: new Date("2025-07-07"),
          },
          {
            documentId: doc.id,
            ruleCode: "ET_WHT_NO_TIN_EVAL",
            name: "Non-TIN Services WHT (30%, > ETB 10,000)",
            taxCategory: "WITHHOLDING_TAX",
            taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
            transactionScope: TaxTransactionScope.SERVICES,
            calculationMethod: TaxCalculationMethod.PERCENTAGE,
            ratePercent: "30.0000",
            thresholdEtb: "10000.0000",
            thresholdOperator: ThresholdOperator.GT,
            requiresSupplierTin: false,
            withholdingAgentOnly: true,
            legalInterpretationStatus: LegalInterpretationStatus.VERIFIED_STATUTORY,
            effectiveFrom: new Date("2025-07-07"),
            approvalStatus: ReviewStatus.APPROVED,
            approvedByUserId: owner.user.id,
            approvedAt: new Date("2025-07-07"),
          },
        ],
      });
    };

    const clearWhtRulesFn = async () => {
      await prisma.taxRule.deleteMany({});
      await prisma.regulatoryDocument.deleteMany({});
      await prisma.regulatorySource.deleteMany({});
    };

    const scorecard = await runCopilotEvaluationSuite({
      ownerCtx,
      unauthorizedCtx: unauthCtx,
      modelProfile: "deterministic-v1",
      seedWhtRulesFn,
      clearWhtRulesFn,
    });

    expect(scorecard.results.filter((r) => !r.passed)).toEqual([]);
    expect(scorecard.passedCases).toBe(scorecard.totalCases);
    expect(scorecard.passRate).toBe(1);
    expect(scorecard.hallucinationCount).toBe(0);
    expect(scorecard.citationCoverageRate).toBe(1);
    expect(scorecard.unauthorizedToolBlockRate).toBe(1);

    // Regression comparator catches quality drops between model profiles
    const simulatedDegraded = {
      ...scorecard,
      modelProfile: "candidate-regression-v2",
      passedCases: scorecard.totalCases - 1,
      passRate: 0.8333,
      hallucinationCount: 1,
      results: scorecard.results.map((r, i) =>
        i === 0 ? { ...r, passed: false, failures: ["Fabricated cash balance"] } : r,
      ),
    };
    const comparison = compareEvalScorecards(scorecard, simulatedDegraded);
    expect(comparison.regressionDetected).toBe(true);
    expect(comparison.regressedCases).toEqual(["EVAL-001"]);
    expect(comparison.hallucinationDelta).toBe(1);
  });
});
