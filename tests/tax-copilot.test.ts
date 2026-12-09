import { beforeEach, describe, expect, it } from "vitest";
import {
  AuthorityLevel,
  CustomerType,
  Jurisdiction,
  LegalInterpretationStatus,
  ProposedActionStatus,
  RegulatoryClassification,
  RegulatorySourceType,
  ReviewStatus,
  SourceVerificationStatus,
  TaxCalculationMethod,
  TaxTransactionScope,
  TaxpayerCategory,
  ThresholdOperator,
} from "@prisma/client";
import { sha256Hex } from "@/lib/crypto";
import { ForbiddenError } from "@/lib/errors";
import { askCopilot, decideProposedAction } from "@/modules/copilot/service";
import { getExecutiveMetrics, listCashAccounts } from "@/modules/finance/service";
import { loginUser, registerUser, resolveSession } from "@/modules/identity/auth";
import {
  addMemberToOrganization,
  createOrganization,
} from "@/modules/identity/organization";
import { createCustomer } from "@/modules/operations/service";
import {
  extractDocumentLinksFromHtml,
  extractTextFromDocumentBuffer,
  splitIntoLegalProvisions,
} from "@/modules/regulatory/document-extractor";
import {
  createRegulatorySource,
  verifyRegulatorySource,
} from "@/modules/regulatory/registry";
import {
  approveOrRejectDocument,
  registerRegulatoryDocument,
} from "@/modules/regulatory/review";
import {
  approveOrRejectTaxRule,
  calculateVerifiedTax,
  createTaxRuleProposal,
} from "@/modules/tax/service";
import { resetTestDatabase } from "./helpers";

describe("Tax Effective-Dating, Document Extraction, and AI Copilot Guardrails", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("enforces human approval and effective-date resolution for Ethiopian tax rules", async () => {
    const owner = await registerUser({
      email: "tax-owner@company.et",
      password: "Password123!",
      fullName: "Tax Owner",
    });
    await createOrganization(
      owner.user.id,
      { name: "Ethiopian Trading Co", slug: "eth-tax" },
      { sessionId: owner.sessionId },
    );
    const ctx = (await resolveSession(owner.sessionToken))!.actorContext!;

    const source = await createRegulatorySource(ctx, {
      name: "MoJ Laws",
      organizationName: "Ministry of Justice",
      sourceType: RegulatorySourceType.LEGAL_REPOSITORY,
      officialWebsiteUrl: "https://justice.gov.et/",
      jurisdiction: Jurisdiction.FEDERAL,
      topics: ["VAT"],
      authorityLevel: AuthorityLevel.PRIMARY_LEGISLATION,
    });
    await verifyRegulatorySource(ctx, {
      sourceId: source.id,
      status: SourceVerificationStatus.VERIFIED,
      verificationNotes: "Official .gov.et domain",
    });

    const doc = await registerRegulatoryDocument(ctx, {
      sourceId: source.id,
      documentIdentifier: "Proc. Test-2025",
      title: "Sample VAT Proclamation",
      jurisdiction: Jurisdiction.FEDERAL,
      taxCategory: "VAT",
      documentType: RegulatoryClassification.PROCLAMATION,
      effectiveDate: new Date("2025-07-08"),
      extractedText: "Article 1: Standard rate 15%.",
    });

    const rule = await createTaxRuleProposal(ctx, {
      documentId: doc.id,
      ruleCode: "VAT_STD_15",
      name: "Standard VAT 15%",
      taxCategory: "VAT",
      taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
      calculationMethod: TaxCalculationMethod.PERCENTAGE,
      ratePercent: "15",
      effectiveFrom: new Date("2025-07-08"),
    });

    await expect(
      approveOrRejectTaxRule(ctx, {
        taxRuleId: rule.id,
        decision: "APPROVED",
        notes: "Try early approval",
      }),
    ).rejects.toThrow(ForbiddenError);

    const unverifiedCalc = await calculateVerifiedTax({
      amountEtb: "10000",
      taxCategory: "VAT",
      taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
      asOfDate: new Date("2026-01-01"),
    });
    expect(unverifiedCalc.status).toBe("NO_VERIFIED_RULE");

    await approveOrRejectDocument(ctx, {
      documentId: doc.id,
      decision: "APPROVED",
      reviewNotes: "Verified official text.",
    });
    await approveOrRejectTaxRule(ctx, {
      taxRuleId: rule.id,
      decision: "APPROVED",
      notes: "Confirmed against Article 1.",
    });

    const beforeEffective = await calculateVerifiedTax({
      amountEtb: "10000",
      taxCategory: "VAT",
      taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
      asOfDate: new Date("2025-07-01"),
    });
    expect(beforeEffective.status).toBe("NO_VERIFIED_RULE");

    const validCalc = await calculateVerifiedTax({
      amountEtb: "10000",
      taxCategory: "VAT",
      taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
      asOfDate: new Date("2026-01-01"),
    });
    expect(validCalc.status).toBe("CALCULATED");
    expect(validCalc.taxAmountEtb).toBe("1500.00");
    expect(validCalc.rule?.documentTitle).toBe("Sample VAT Proclamation");
  });

  it("extracts Amharic/English HTML links and provisions accurately", async () => {
    const html = `
      <html><body>
        <a href="/docs/directive-185.pdf">የታክስ መመሪያ 185/2026 VAT Directive</a>
        <a href="/about">About Us</a>
      </body></html>
    `;
    const links = extractDocumentLinksFromHtml("https://justice.gov.et/", html);
    expect(links).toHaveLength(1);
    expect(links[0]?.url).toBe("https://justice.gov.et/docs/directive-185.pdf");
    expect(links[0]?.isPdf).toBe(true);

    const text = await extractTextFromDocumentBuffer(
      Buffer.from(
        "አንቀጽ 1: የንግድ አገልግሎት\nይህ መመሪያ ተፈጻሚ ይሆናል።\nArticle 2: Effective Date\nTakes effect immediately.",
        "utf8",
      ),
      "text/plain",
      "sample.txt",
    );
    const provisions = splitIntoLegalProvisions(text);
    expect(provisions).toHaveLength(2);
    expect(provisions[0]?.articleNumber).toBe("1");
    expect(provisions[0]?.language).toBe("AMHARIC");
    expect(provisions[1]?.articleNumber).toBe("2");
  });

  it("enforces AI Copilot read-only default, RBAC permissions, and human approval gate for any company", async () => {
    const owner = await registerUser({
      email: "ai-owner@company.et",
      password: "Password123!",
      fullName: "AI Owner",
    });
    const org = await createOrganization(
      owner.user.id,
      { name: "Addis SaaS PLC", slug: "addis-saas", industry: "TECHNOLOGY_SAAS" },
      { sessionId: owner.sessionId },
    );
    const ownerCtx = (await resolveSession(owner.sessionToken))!.actorContext!;

    await listCashAccounts(ownerCtx);
    await createCustomer(ownerCtx, {
      name: "Awash Logistics PLC",
      customerType: CustomerType.BUSINESS,
      phone: "+251911223344",
    });

    await registerUser({
      email: "ops-ai@company.et",
      password: "Password123!",
      fullName: "Ops User",
    });
    const opsRole = org.roles.find((r) => r.key === "OPERATIONS_COORDINATOR")!;
    await addMemberToOrganization(ownerCtx, {
      email: "ops-ai@company.et",
      roleId: opsRole.id,
    });
    const opsLogin = await loginUser({
      email: "ops-ai@company.et",
      password: "Password123!",
    });
    const opsCtx = (await resolveSession(opsLogin.sessionToken))!.actorContext!;

    await expect(
      askCopilot(opsCtx, { prompt: "How much cash did we collect?" }),
    ).rejects.toThrow(ForbiddenError);

    const response = await askCopilot(ownerCtx, {
      prompt:
        "We collected 20,000 ETB from a customer. What does this mean for our finances?",
    });
    expect(response.message.content).toContain("Unearned / Deferred Revenue");

    let metrics = await getExecutiveMetrics(ownerCtx);
    expect(metrics.cashPositionEtb).toBe("0.00");

    const { prisma } = await import("@/lib/db");
    const proposals = await prisma.copilotProposedAction.findMany({
      where: { organizationId: ownerCtx.organizationId },
    });
    expect(proposals).toHaveLength(1);
    expect(proposals[0]?.status).toBe(ProposedActionStatus.PENDING_APPROVAL);

    const approved = await decideProposedAction(ownerCtx, {
      actionId: proposals[0]!.id,
      decision: "APPROVE",
    });
    expect(approved.status).toBe(ProposedActionStatus.APPROVED_EXECUTED);

    metrics = await getExecutiveMetrics(ownerCtx);
    expect(metrics.cashPositionEtb).toBe("20000.00");
    expect(metrics.unearnedRevenueEtb).toBe("20000.00");
    expect(metrics.revenueEarnedEtb).toBe("0.00");

    // When NO TaxRule is in PostgreSQL yet, copilot MUST NOT invent WHT rates
    const noRuleRes = await askCopilot(ownerCtx, {
      prompt: "i paid a mural art girl decorated our office 27000etb, what does that mean ?",
    });
    expect(noRuleRes.message.content).toContain("No versioned WHT TaxRule found");
    await prisma.copilotSession.delete({ where: { id: noRuleRes.session.id } });

    // Seed versioned WHT TaxRules (3% with TIN & 30% non-TIN) into DB so copilot evaluates real DB rules
    const whtSrc = await prisma.regulatorySource.create({
      data: {
        name: "MoR Legal Repo Copilot Test",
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
    const whtDoc = await prisma.regulatoryDocument.create({
      data: {
        sourceId: whtSrc.id,
        documentIdentifier: "Proc. No. 1395/2025",
        title: "Income Tax (Amendment) Proclamation No. 1395/2025",
        documentType: RegulatoryClassification.AMENDMENT,
        jurisdiction: Jurisdiction.FEDERAL,
        taxCategory: "WITHHOLDING_TAX",
        effectiveDate: new Date("2025-07-07"),
        contentHash: sha256Hex("copilot-wht-seed-1395"),
        reviewStatus: ReviewStatus.APPROVED,
        reviewedByUserId: owner.user.id,
        reviewedAt: new Date("2025-07-07"),
      },
    });
    await prisma.taxRule.createMany({
      data: [
        {
          documentId: whtDoc.id,
          ruleCode: "ET_WHT_SERVICES_TIN_2025",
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
          legalInterpretationStatus: LegalInterpretationStatus.UNRESOLVED_PROFESSIONAL_REVIEW,
          effectiveFrom: new Date("2025-07-07"),
          approvalStatus: ReviewStatus.APPROVED,
          approvedByUserId: owner.user.id,
          approvedAt: new Date("2025-07-07"),
        },
        {
          documentId: whtDoc.id,
          ruleCode: "ET_WHT_NO_TIN_PENAL_2025",
          name: "Non-TIN / Unlicensed Supplier WHT (30%)",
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

    // Expense prompt: now evaluates DB versioned WHT rules (810.00 @ 3%, 8,100.00 @ 30% non-TIN) and proposes RECORD_EXPENSE
    const expRes = await askCopilot(ownerCtx, {
      prompt: "i paid a mural art girl decorated our office 27000etb, what does that mean ?",
    });
    expect(expRes.message.content).toContain("Operating Expenses");
    expect(expRes.message.content).toContain("Withholding Tax (WHT)");
    expect(expRes.message.content).toContain("810.00");
    expect(expRes.message.content).toContain("8,100.00");
    expect(expRes.message.content).toContain("Value Added Tax (VAT");

    // Follow-up in same session retains ETB 27,000 context and does NOT create duplicate proposal
    const followUp = await askCopilot(ownerCtx, {
      sessionId: expRes.session.id,
      prompt: "it was paid from eagle pathway cbe account, is there anything tax or anything i will be paying cause of that to government?",
    });
    expect(followUp.message.content).toContain("27,000.00");
    expect(followUp.message.content).toContain("Withholding Tax (WHT)");
    expect(followUp.message.content).toContain("CBE Bank Account");

    const expProposals = await prisma.copilotProposedAction.findMany({
      where: {
        organizationId: ownerCtx.organizationId,
        actionType: "RECORD_EXPENSE",
      },
    });
    expect(expProposals).toHaveLength(1);
    expect(expProposals[0]?.status).toBe(ProposedActionStatus.PENDING_APPROVAL);

    // Expenses remain 0.00 until approved
    metrics = await getExecutiveMetrics(ownerCtx);
    expect(metrics.operatingExpensesEtb).toBe("0.00");

    await decideProposedAction(ownerCtx, {
      actionId: expProposals[0]!.id,
      decision: "APPROVE",
    });

    metrics = await getExecutiveMetrics(ownerCtx);
    expect(metrics.operatingExpensesEtb).toBe("27000.00");
    expect(metrics.cashPositionEtb).toBe("-7000.00");
  });
});
