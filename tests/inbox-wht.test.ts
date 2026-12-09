import { beforeEach, describe, expect, it } from "vitest";
import {
  AuthorityLevel,
  InboxDirection,
  InboxItemStatus,
  InboxSourceChannel,
  Jurisdiction,
  LegalInterpretationStatus,
  RegulatoryClassification,
  RegulatorySourceType,
  ReviewStatus,
  SourceVerificationStatus,
  SupplierWhtStatus,
  TaxCalculationMethod,
  TaxTransactionScope,
  TaxpayerCategory,
  ThresholdOperator,
  TransactionClassification,
  WhtComplianceStatus,
} from "@prisma/client";
import { sha256Hex } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { getFinancialStatements } from "@/modules/accounting/reports";
import { getExecutiveMetrics, listCashAccounts } from "@/modules/finance/service";
import { registerUser, resolveSession } from "@/modules/identity/auth";
import { createOrganization } from "@/modules/identity/organization";
import { parseEthiopianBankInput } from "@/modules/inbox/parser";
import { ingestToInbox, postInboxItem } from "@/modules/inbox/service";
import { resetTestDatabase } from "./helpers";

describe("Universal Dropzone, CBE/Telebirr/CSV Parser, WHT Splits & True Spendable Cash", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("parses CBE SMS, Telebirr SMS, and Bank CSV exports accurately", () => {
    const cbe = parseEthiopianBankInput(
      "Dear Customer, You have transfered ETB 27,000.00 to Tigist Mulugeta on 09/12/2026. Ref: FT26343MURAL",
    );
    expect(cbe).toHaveLength(1);
    expect(cbe[0]?.sourceChannel).toBe(InboxSourceChannel.CBE_SMS);
    expect(cbe[0]?.direction).toBe(InboxDirection.OUTFLOW);
    expect(cbe[0]?.externalRef).toBe("FT26343MURAL");
    expect(cbe[0]?.amountEtb).toBe("27000.00");
    expect(cbe[0]?.classification).toBe(TransactionClassification.UNCERTAIN);

    const telebirr = parseEthiopianBankInput(
      "You have received ETB 20,000.00 from Blue Nile Trading on 09-12-2026. Transaction ID: BKL882311.",
    );
    expect(telebirr).toHaveLength(1);
    expect(telebirr[0]?.sourceChannel).toBe(InboxSourceChannel.TELEBIRR_SMS);
    expect(telebirr[0]?.direction).toBe(InboxDirection.INFLOW);
    expect(telebirr[0]?.externalRef).toBe("BKL882311");
    expect(telebirr[0]?.classification).toBe(TransactionClassification.UNCERTAIN);

    const csv = parseEthiopianBankInput(
      "Date,Description,Debit,Credit,Reference\n2026-12-09,Office Rent,15000,0,FT100\n2026-12-09,Client Advance,0,50000,FT101",
    );
    expect(csv).toHaveLength(2);
    expect(csv[0]?.direction).toBe(InboxDirection.OUTFLOW);
    expect(csv[0]?.classification).toBe(TransactionClassification.SUPPLIER_PAYMENT);
    expect(csv[1]?.direction).toBe(InboxDirection.INFLOW);
    expect(csv[1]?.classification).toBe(TransactionClassification.CUSTOMER_RECEIPT);
  });

  it("deduplicates repeated SMS imports, posts split-WHT journals, and calculates True Spendable Cash", async () => {
    const owner = await registerUser({
      email: "inbox-owner@company.et",
      password: "Password123!",
      fullName: "Inbox Owner",
    });
    await createOrganization(
      owner.user.id,
      { name: "Addis Digital PLC", slug: "addis-digital", industry: "TECHNOLOGY_SAAS" },
      { sessionId: owner.sessionId },
    );
    const ctx = (await resolveSession(owner.sessionToken))!.actorContext!;
    const cashAccounts = await listCashAccounts(ctx);
    const cashId = cashAccounts[0]!.id;

    // Seed versioned statutory WHT rules so the inbox engine computes WHT from DB rules
    const src = await prisma.regulatorySource.create({
      data: {
        name: "MoR Statutory Registry",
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
        contentHash: sha256Hex("inbox-wht-seed-1395"),
        reviewStatus: ReviewStatus.APPROVED,
        reviewedByUserId: owner.user.id,
        reviewedAt: new Date("2025-07-07"),
      },
    });
    await prisma.taxRule.create({
      data: {
        documentId: doc.id,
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
    });

    // 1. Ingest a client deposit SMS + a CBE contractor expense SMS
    const batch = await ingestToInbox(ctx, {
      rawText: [
        "You have received ETB 50,000.00 from Abyssinia Retail on 09-12-2026. Transaction ID: BKL50000",
        "Dear Customer, You have transfered ETB 27,000.00 to Tigist Mulugeta on 09/12/2026. Ref: FT26343MURAL",
      ].join("\n"),
    });
    expect(batch.createdCount).toBe(2);

    // Re-ingesting the same SMS lines skips duplicates cleanly
    const dupBatch = await ingestToInbox(ctx, {
      rawText:
        "Dear Customer, You have transfered ETB 27,000.00 to Tigist Mulugeta on 09/12/2026. Ref: FT26343MURAL",
    });
    expect(dupBatch.createdCount).toBe(0);
    expect(dupBatch.duplicatesSkipped).toBe(1);

    const inflowItem = batch.items.find((i) => i.direction === InboxDirection.INFLOW)!;
    const outflowItem = batch.items.find((i) => i.direction === InboxDirection.OUTFLOW)!;

    // 2. Post inflow -> Cash +50,000, Unearned Revenue +50,000 (True Spendable Cash = 0.00!)
    const postedIn = await postInboxItem(ctx, {
      inboxId: inflowItem.id,
      classification: TransactionClassification.CUSTOMER_RECEIPT,
      cashAccountId: cashId,
      whtMode: "NONE",
    });
    expect(postedIn.status).toBe(InboxItemStatus.POSTED);

    let metrics = await getExecutiveMetrics(ctx);
    expect(metrics.cashPositionEtb).toBe("50000.00");
    expect(metrics.unearnedRevenueEtb).toBe("50000.00");
    expect(metrics.trueSpendableCashEtb).toBe("0.00");

    // 3. Post 27,000 ETB service expense with 3% WHT withheld (810 ETB -> Tax Payable, 26,190 -> Bank)
    const postedOut = await postInboxItem(ctx, {
      inboxId: outflowItem.id,
      classification: TransactionClassification.SUPPLIER_PAYMENT,
      supplierStatus: SupplierWhtStatus.TIN_AND_LICENSE,
      cashAccountId: cashId,
      whtMode: "WITHHOLD_3_PCT",
      supplierTin: "0099887766",
    });
    expect(postedOut.status).toBe(InboxItemStatus.POSTED);

    metrics = await getExecutiveMetrics(ctx);
    expect(metrics.cashPositionEtb).toBe("23810.00"); // 50,000 - 26,190
    expect(metrics.taxPayablesEtb).toBe("810.00");
    expect(metrics.operatingExpensesEtb).toBe("27000.00");
    // True Spendable Cash = 23,810 - 50,000 (unearned) - 810 (WHT payable) = -27,000.00!
    expect(metrics.trueSpendableCashEtb).toBe("-27000.00");
    expect(metrics.whtComplianceGapsCount).toBe(0);

    const savedExpense = await prisma.expense.findFirst({
      where: { organizationId: ctx.organizationId },
    });
    expect(savedExpense?.whtComplianceStatus).toBe(WhtComplianceStatus.WITHHELD_COMPLIANT);
    expect(savedExpense?.whtWithheldEtb.toFixed(2)).toBe("810.00");

    const statements = await getFinancialStatements(ctx);
    expect(statements.trialBalance.isBalanced).toBe(true);
    expect(statements.balanceSheet.isBalanced).toBe(true);
  });
});
