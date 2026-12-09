import {
  CashAccountType,
  ContentLanguage,
  CustomerType,
  InboxItemStatus,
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
  WhtSupplyType,
} from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { ConflictError, ValidationError } from "@/lib/errors";
import { sha256Hex } from "@/lib/crypto";
import { getFinancialStatements } from "@/modules/accounting/reports";
import { postJournalEntry } from "@/modules/accounting/journal";
import {
  getExecutiveMetrics,
  getSpendableCashWaterfall,
  issueCustomerInvoice,
  listCashAccounts,
  recordExpense,
  recordPayment,
} from "@/modules/finance/service";
import { registerUser, resolveSession } from "@/modules/identity/auth";
import { createOrganization, updateOrganizationProfile } from "@/modules/identity/organization";
import { classifyTransactionText } from "@/modules/inbox/parser";
import { ingestToInbox, postInboxItem } from "@/modules/inbox/service";
import { reconcileInboxWithExistingRecord } from "@/modules/reconciliation/service";
import { evaluateWhtEligibility } from "@/modules/tax/wht-engine";
import { resetTestDatabase } from "./helpers";

async function seedWhtVersionedRules(approverUserId: string) {
  const source = await prisma.regulatorySource.create({
    data: {
      name: "Ministry of Revenue Test Registry",
      organizationName: "Ministry of Revenue",
      sourceType: RegulatorySourceType.LEGAL_REPOSITORY,
      officialWebsiteUrl: "https://mor.gov.et/",
      jurisdiction: Jurisdiction.FEDERAL,
      topics: ["WITHHOLDING_TAX"],
      authorityLevel: "PRIMARY_LEGISLATION",
      verificationStatus: SourceVerificationStatus.VERIFIED,
      verifiedByUserId: approverUserId,
      verifiedAt: new Date("2025-07-07T00:00:00Z"),
    },
  });

  const docOld = await prisma.regulatoryDocument.create({
    data: {
      sourceId: source.id,
      documentIdentifier: "Proc. No. 979/2016",
      title: "Federal Income Tax Proclamation No. 979/2016 (Pre-2025 Amendment)",
      documentType: RegulatoryClassification.PROCLAMATION,
      jurisdiction: Jurisdiction.FEDERAL,
      taxCategory: "WITHHOLDING_TAX",
      effectiveDate: new Date("2016-07-08"),
      expiryDate: new Date("2025-07-06"),
      extractedText:
        "2% WHT on goods > ETB 10,000 and services > ETB 3,000; 30% without TIN/license.",
      contentHash: sha256Hex("proc-979-2016"),
      reviewStatus: ReviewStatus.APPROVED,
      reviewedByUserId: approverUserId,
      reviewedAt: new Date("2025-07-07T00:00:00Z"),
    },
  });

  const provOld = await prisma.legalProvision.create({
    data: {
      documentId: docOld.id,
      articleNumber: "92",
      heading: "Domestic WHT (2016–2025)",
      provisionText: "2% WHT on goods > ETB 10,000 and services > ETB 3,000.",
      language: ContentLanguage.ENGLISH,
      effectiveDate: new Date("2016-07-08"),
      expiryDate: new Date("2025-07-06"),
    },
  });

  const doc2025 = await prisma.regulatoryDocument.create({
    data: {
      sourceId: source.id,
      documentIdentifier: "Proc. No. 1395/2025",
      title: "Income Tax (Amendment) Proclamation No. 1395/2025",
      documentType: RegulatoryClassification.AMENDMENT,
      jurisdiction: Jurisdiction.FEDERAL,
      taxCategory: "WITHHOLDING_TAX",
      effectiveDate: new Date("2025-07-07"),
      supersedesDocumentId: docOld.id,
      versionNumber: 2,
      extractedText:
        "3% WHT on domestic supply of goods > ETB 20,000 and services > ETB 10,000; 30% if no TIN/license.",
      contentHash: sha256Hex("proc-1395-2025"),
      reviewStatus: ReviewStatus.APPROVED,
      reviewedByUserId: approverUserId,
      reviewedAt: new Date("2025-07-07T00:00:00Z"),
    },
  });

  const prov2025 = await prisma.legalProvision.create({
    data: {
      documentId: doc2025.id,
      articleNumber: "92 (Amended)",
      heading: "Revised Domestic WHT (3% / 30%)",
      provisionText:
        "3% WHT on goods > ETB 20,000 and services > ETB 10,000; 30% if no TIN/license.",
      language: ContentLanguage.ENGLISH,
      effectiveDate: new Date("2025-07-07"),
    },
  });

  await prisma.taxRule.createMany({
    data: [
      {
        documentId: docOld.id,
        provisionId: provOld.id,
        ruleCode: "ET-WHT-2016-GOODS-2",
        name: "Domestic WHT 2% on Goods > 10,000 (Historical)",
        taxCategory: "WITHHOLDING_TAX",
        taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
        transactionScope: TaxTransactionScope.GOODS,
        calculationMethod: TaxCalculationMethod.PERCENTAGE,
        ratePercent: "2.0000",
        thresholdEtb: "10000.0000",
        thresholdOperator: ThresholdOperator.GT,
        withholdingAgentOnly: true,
        requiresSupplierTin: true,
        legalInterpretationStatus: LegalInterpretationStatus.VERIFIED_STATUTORY,
        effectiveFrom: new Date("2016-07-08"),
        effectiveTo: new Date("2025-07-06"),
        approvalStatus: ReviewStatus.APPROVED,
        approvedByUserId: approverUserId,
        approvedAt: new Date("2025-07-07T00:00:00Z"),
      },
      {
        documentId: doc2025.id,
        provisionId: prov2025.id,
        ruleCode: "ET-WHT-2025-GOODS-3",
        name: "Domestic WHT 3% on Goods > ETB 20,000",
        taxCategory: "WITHHOLDING_TAX",
        taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
        transactionScope: TaxTransactionScope.GOODS,
        calculationMethod: TaxCalculationMethod.PERCENTAGE,
        ratePercent: "3.0000",
        thresholdEtb: "20000.0000",
        thresholdOperator: ThresholdOperator.GT,
        withholdingAgentOnly: true,
        requiresSupplierTin: true,
        legalInterpretationStatus: LegalInterpretationStatus.VERIFIED_STATUTORY,
        effectiveFrom: new Date("2025-07-07"),
        approvalStatus: ReviewStatus.APPROVED,
        approvedByUserId: approverUserId,
        approvedAt: new Date("2025-07-07T00:00:00Z"),
      },
      {
        documentId: doc2025.id,
        provisionId: prov2025.id,
        ruleCode: "ET-WHT-2025-SERVICES-3",
        name: "Domestic WHT 3% on Services > ETB 10,000",
        taxCategory: "WITHHOLDING_TAX",
        taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
        transactionScope: TaxTransactionScope.SERVICES,
        calculationMethod: TaxCalculationMethod.PERCENTAGE,
        ratePercent: "3.0000",
        thresholdEtb: "10000.0000",
        thresholdOperator: ThresholdOperator.GT,
        withholdingAgentOnly: true,
        requiresSupplierTin: true,
        legalInterpretationStatus: LegalInterpretationStatus.UNRESOLVED_PROFESSIONAL_REVIEW,
        boundaryNote:
          "Exact ETB 10,000.00 service wording ('involving Birr 10,000' vs '> ETB 10,000') requires tax counsel confirmation.",
        effectiveFrom: new Date("2025-07-07"),
        approvalStatus: ReviewStatus.APPROVED,
        approvedByUserId: approverUserId,
        approvedAt: new Date("2025-07-07T00:00:00Z"),
      },
      {
        documentId: doc2025.id,
        provisionId: prov2025.id,
        ruleCode: "ET-WHT-2025-GOODS-NO-TIN-30",
        name: "Non-TIN WHT 30% on Goods > ETB 20,000",
        taxCategory: "WITHHOLDING_TAX",
        taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
        transactionScope: TaxTransactionScope.GOODS,
        calculationMethod: TaxCalculationMethod.PERCENTAGE,
        ratePercent: "30.0000",
        thresholdEtb: "20000.0000",
        thresholdOperator: ThresholdOperator.GT,
        withholdingAgentOnly: true,
        requiresSupplierTin: false,
        legalInterpretationStatus: LegalInterpretationStatus.VERIFIED_STATUTORY,
        effectiveFrom: new Date("2025-07-07"),
        approvalStatus: ReviewStatus.APPROVED,
        approvedByUserId: approverUserId,
        approvedAt: new Date("2025-07-07T00:00:00Z"),
      },
    ],
  });
}

describe("Financial Intelligence Hardening", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("enforces versioned statutory WHT boundaries, historical dates, agent status, and exemptions", async () => {
    const owner = await registerUser({
      email: "wht-audit@company.et",
      password: "Password123!",
      fullName: "Tax Auditor",
    });
    const org = await createOrganization(
      owner.user.id,
      {
        name: "Eagle Audit PLC",
        slug: "eagle-audit-plc",
        legalEntityType: "PLC",
        isWithholdingAgent: true,
      },
      { sessionId: owner.sessionId },
    );
    await seedWhtVersionedRules(owner.user.id);

    // 1. Goods exact ETB 20,000.00 -> NOT eligible (law requires MORE than ETB 20,000)
    const goodsAt20k = await evaluateWhtEligibility({
      organizationId: org.organization.id,
      classification: TransactionClassification.SUPPLIER_PAYMENT,
      supplyType: WhtSupplyType.GOODS,
      supplierStatus: SupplierWhtStatus.TIN_AND_LICENSE,
      grossAmountEtb: "20000.00",
      transactionDate: new Date("2026-03-01"),
    });
    expect(goodsAt20k.eligible).toBe(false);
    expect(goodsAt20k.whtAmountEtb).toBe("0.00");

    // 2. Goods ETB 20,000.01 -> Eligible at 3% = 600.00
    const goodsOver20k = await evaluateWhtEligibility({
      organizationId: org.organization.id,
      classification: TransactionClassification.SUPPLIER_PAYMENT,
      supplyType: WhtSupplyType.GOODS,
      supplierStatus: SupplierWhtStatus.TIN_AND_LICENSE,
      grossAmountEtb: "20000.01",
      transactionDate: new Date("2026-03-01"),
    });
    expect(goodsOver20k.eligible).toBe(true);
    expect(goodsOver20k.ratePercent).toBe("3.00");
    expect(goodsOver20k.whtAmountEtb).toBe("600.00");
    expect(goodsOver20k.documentIdentifier).toBe("Proc. No. 1395/2025");

    // 3. Services boundary: 9,999.99 false, exact 10,000.00 flagged UNRESOLVED_PROFESSIONAL_REVIEW, 10,000.01 true
    const svcUnder10k = await evaluateWhtEligibility({
      organizationId: org.organization.id,
      classification: TransactionClassification.SUPPLIER_PAYMENT,
      supplyType: WhtSupplyType.SERVICES,
      supplierStatus: SupplierWhtStatus.TIN_AND_LICENSE,
      grossAmountEtb: "9999.99",
      transactionDate: new Date("2026-03-01"),
    });
    expect(svcUnder10k.eligible).toBe(false);

    const svcExact10k = await evaluateWhtEligibility({
      organizationId: org.organization.id,
      classification: TransactionClassification.SUPPLIER_PAYMENT,
      supplyType: WhtSupplyType.SERVICES,
      supplierStatus: SupplierWhtStatus.TIN_AND_LICENSE,
      grossAmountEtb: "10000.00",
      transactionDate: new Date("2026-03-01"),
    });
    expect(svcExact10k.eligible).toBe(false);
    expect(svcExact10k.requiresProfessionalReview).toBe(true);
    expect(svcExact10k.legalInterpretationStatus).toBe(
      LegalInterpretationStatus.UNRESOLVED_PROFESSIONAL_REVIEW,
    );

    const svcOver10k = await evaluateWhtEligibility({
      organizationId: org.organization.id,
      classification: TransactionClassification.SUPPLIER_PAYMENT,
      supplyType: WhtSupplyType.SERVICES,
      supplierStatus: SupplierWhtStatus.TIN_AND_LICENSE,
      grossAmountEtb: "10000.01",
      transactionDate: new Date("2026-03-01"),
    });
    expect(svcOver10k.eligible).toBe(true);
    expect(svcOver10k.ratePercent).toBe("3.00");
    expect(svcOver10k.whtAmountEtb).toBe("300.00");

    // 4. Historical date in 2024 uses Proclamation 979/2016 2% rule (> 10,000 goods)
    const historicalGoods = await evaluateWhtEligibility({
      organizationId: org.organization.id,
      classification: TransactionClassification.SUPPLIER_PAYMENT,
      supplyType: WhtSupplyType.GOODS,
      supplierStatus: SupplierWhtStatus.TIN_AND_LICENSE,
      grossAmountEtb: "15000.00",
      transactionDate: new Date("2024-05-10"),
    });
    expect(historicalGoods.eligible).toBe(true);
    expect(historicalGoods.ratePercent).toBe("2.00");
    expect(historicalGoods.whtAmountEtb).toBe("300.00");
    expect(historicalGoods.documentIdentifier).toBe("Proc. No. 979/2016");

    // 5. No TIN/License goods > 20,000 -> 30% penal WHT
    const noTinGoods = await evaluateWhtEligibility({
      organizationId: org.organization.id,
      classification: TransactionClassification.SUPPLIER_PAYMENT,
      supplyType: WhtSupplyType.GOODS,
      supplierStatus: SupplierWhtStatus.NO_TIN_OR_LICENSE,
      grossAmountEtb: "25000.00",
      transactionDate: new Date("2026-03-01"),
    });
    expect(noTinGoods.eligible).toBe(true);
    expect(noTinGoods.ratePercent).toBe("30.00");
    expect(noTinGoods.whtAmountEtb).toBe("7500.00");

    // 6. Exemptions & Non-WHT classifications (EXEMPT_MICRO_OR_GOV, BANK_CHARGE, INTERNAL_TRANSFER, PAYROLL)
    const exemptVendor = await evaluateWhtEligibility({
      organizationId: org.organization.id,
      classification: TransactionClassification.SUPPLIER_PAYMENT,
      supplyType: WhtSupplyType.SERVICES,
      supplierStatus: SupplierWhtStatus.EXEMPT_MICRO_OR_GOV,
      grossAmountEtb: "50000.00",
      transactionDate: new Date("2026-03-01"),
    });
    expect(exemptVendor.eligible).toBe(false);

    for (const nonWht of [
      TransactionClassification.BANK_CHARGE,
      TransactionClassification.INTERNAL_TRANSFER,
      TransactionClassification.LOAN_PROCEEDS,
      TransactionClassification.PAYROLL,
    ]) {
      const res = await evaluateWhtEligibility({
        organizationId: org.organization.id,
        classification: nonWht,
        supplyType: WhtSupplyType.SERVICES,
        supplierStatus: SupplierWhtStatus.TIN_AND_LICENSE,
        grossAmountEtb: "50000.00",
        transactionDate: new Date("2026-03-01"),
      });
      expect(res.eligible).toBe(false);
    }

    // 7. Non-withholding agent organization (Sole Proprietor exempt from WHT agent status)
    const ctx = (await resolveSession(owner.sessionToken))!.actorContext!;
    await updateOrganizationProfile(ctx, {
      legalEntityType: "SOLE_PROPRIETOR",
      isWithholdingAgent: false,
    });
    const nonAgent = await evaluateWhtEligibility({
      organizationId: org.organization.id,
      classification: TransactionClassification.SUPPLIER_PAYMENT,
      supplyType: WhtSupplyType.GOODS,
      supplierStatus: SupplierWhtStatus.TIN_AND_LICENSE,
      grossAmountEtb: "50000.00",
      transactionDate: new Date("2026-03-01"),
    });
    expect(nonAgent.eligible).toBe(false);
  });

  it("classifies 12+ transaction types, holds UNCERTAIN items pending, and reconciles duplicates without double posting", async () => {
    const owner = await registerUser({
      email: "reconcile-owner@company.et",
      password: "Password123!",
      fullName: "Finance Controller",
    });
    await createOrganization(
      owner.user.id,
      { name: "Horizon Trading PLC", slug: "horizon-trading" },
      { sessionId: owner.sessionId },
    );
    const ctx = (await resolveSession(owner.sessionToken))!.actorContext!;
    const accounts = await prisma.account.findMany({
      where: { organizationId: ctx.organizationId },
    });
    const rentAccount = accounts.find((a) => a.systemRole === "RENT_EXPENSE")!;
    const cashAccounts = await listCashAccounts(ctx);
    const primaryBank = cashAccounts.find((c) => c.accountType === CashAccountType.BANK)!;
    const secondaryCash = await prisma.cashAccount.create({
      data: {
        organizationId: ctx.organizationId,
        name: "Petty Cash Box",
        accountType: CashAccountType.CASH,
        glAccountId: accounts.find((a) => a.systemRole === "CASH_ON_HAND")!.id,
      },
    });

    // Classifier coverage across non-expense/non-revenue types
    expect(
      classifyTransactionText("OUTFLOW", "Internal transfer from CBE to petty cash")
        .classification,
    ).toBe(TransactionClassification.INTERNAL_TRANSFER);
    expect(
      classifyTransactionText("INFLOW", "Disbursed working capital loan proceeds")
        .classification,
    ).toBe(TransactionClassification.LOAN_PROCEEDS);
    expect(
      classifyTransactionText("OUTFLOW", "Monthly loan principal repayment to Bank")
        .classification,
    ).toBe(TransactionClassification.LOAN_REPAYMENT);
    expect(
      classifyTransactionText("INFLOW", "Owner capital contribution deposit")
        .classification,
    ).toBe(TransactionClassification.OWNER_CONTRIBUTION);
    expect(
      classifyTransactionText("OUTFLOW", "Owner drawing withdrawal").classification,
    ).toBe(TransactionClassification.OWNER_WITHDRAWAL);
    expect(
      classifyTransactionText("OUTFLOW", "Bank service charge fee ETB 50")
        .classification,
    ).toBe(TransactionClassification.BANK_CHARGE);
    expect(
      classifyTransactionText("OUTFLOW", "Monthly staff payroll salary").classification,
    ).toBe(TransactionClassification.PAYROLL);
    expect(
      classifyTransactionText("OUTFLOW", "CBE transfer to Abebe Kebede").classification,
    ).toBe(TransactionClassification.UNCERTAIN);

    // Record an existing manual expense first
    const existingExp = await recordExpense(ctx, {
      vendorName: "Bole Property Management",
      description: "Office Rent Payment",
      amountEtb: "30000",
      whtRatePercent: "0",
      whtWithheldEtb: "0",
      categoryAccountId: rentAccount.id,
      cashAccountId: primaryBank.id,
      expenseDate: new Date("2026-12-09"),
      receiptReference: "FT26343RENT99",
    });

    // Now import matching SMS + an UNCERTAIN SMS, plus a separate Bank CSV internal transfer
    const smsBatch = await ingestToInbox(ctx, {
      rawText: [
        "Dear Customer, You have transfered ETB 30,000.00 to Bole Property Management on 09/12/2026. Ref: FT26343RENT99",
        "Dear Customer, You have transfered ETB 5,000.00 to Abebe Bekele on 09/12/2026. Ref: FT26343UNK1",
      ].join("\n"),
    });
    expect(smsBatch.createdCount).toBe(2);

    const csvBatch = await ingestToInbox(ctx, {
      rawText:
        "Date,Description,Debit,Credit,Reference\n2026-12-09,Internal Transfer to Petty Cash,8000,0,FT26343XFER1",
    });
    expect(csvBatch.createdCount).toBe(1);

    const dupItem = smsBatch.items.find((i) => i.externalRef === "FT26343RENT99")!;
    const uncertainItem = smsBatch.items.find((i) => i.externalRef === "FT26343UNK1")!;
    const transferItem = csvBatch.items.find((i) => i.externalRef === "FT26343XFER1")!;

    // 1. UNCERTAIN item must remain blocked from blind posting
    await expect(
      postInboxItem(ctx, {
        inboxId: uncertainItem.id,
        cashAccountId: primaryBank.id,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    // 2. Potential duplicate expense detected with >= 0.80 confidence -> blocks blind posting
    expect(dupItem.matchedEntityType).toBe("EXPENSE");
    expect(dupItem.matchedEntityId).toBe(existingExp.expense.id);
    expect(Number(dupItem.matchConfidence)).toBeGreaterThanOrEqual(0.8);

    await expect(
      postInboxItem(ctx, {
        inboxId: dupItem.id,
        classification: TransactionClassification.SUPPLIER_PAYMENT,
        cashAccountId: primaryBank.id,
        categoryAccountId: rentAccount.id,
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    // Reconcile links to existing journal without double posting!
    const reconciled = await reconcileInboxWithExistingRecord(ctx, {
      inboxId: dupItem.id,
      matchedEntityType: "EXPENSE",
      matchedEntityId: existingExp.expense.id,
    });
    expect(reconciled.status).toBe(InboxItemStatus.RECONCILED);
    expect(reconciled.postedJournalEntryId).toBe(existingExp.journalEntry!.id);

    // 3. Internal transfer debits target cash account & credits source cash account (zero P&L impact)
    const postedXfer = await postInboxItem(ctx, {
      inboxId: transferItem.id,
      cashAccountId: primaryBank.id,
      targetCashAccountId: secondaryCash.id,
    });
    expect(postedXfer.status).toBe(InboxItemStatus.POSTED);

    const metrics = await getExecutiveMetrics(ctx);
    expect(metrics.operatingExpensesEtb).toBe("30000.00"); // NOT 60,000 and NOT 38,000!
    const fs = await getFinancialStatements(ctx);
    expect(fs.trialBalance.isBalanced).toBe(true);
  });

  it("computes Spendable Cash waterfall accurately without double counting unpaid advance AR or restricted cash", async () => {
    const owner = await registerUser({
      email: "waterfall@company.et",
      password: "Password123!",
      fullName: "Treasury Lead",
    });
    await createOrganization(
      owner.user.id,
      { name: "Cascade Services PLC", slug: "cascade-services" },
      { sessionId: owner.sessionId },
    );
    const ctx = (await resolveSession(owner.sessionToken))!.actorContext!;

    const accounts = await prisma.account.findMany({
      where: { organizationId: ctx.organizationId },
    });
    const bankAcc = accounts.find((a) => a.systemRole === "BANK_DEFAULT")!;
    const restrictedGl = accounts.find((a) => a.systemRole === "CASH_RESTRICTED")!;
    const equityAcc = accounts.find((a) => a.systemRole === "EQUITY_CAPITAL")!;
    const unearnedAcc = accounts.find((a) => a.systemRole === "UNEARNED_REVENUE")!;
    const rentAcc = accounts.find((a) => a.systemRole === "RENT_EXPENSE")!;
    const accruedPayAcc = accounts.find((a) => a.systemRole === "ACCRUED_PAYABLE")!;
    const ddcAcc = accounts.find((a) => a.systemRole === "DIRECT_DELIVERY_COST")!;

    const cashAccounts = await listCashAccounts(ctx);
    const bankCashAccount = cashAccounts.find((c) => c.accountType === CashAccountType.BANK)!;

    // Step 1: Owner injects ETB 100,000 unrestricted bank + ETB 20,000 restricted escrow bank
    await postJournalEntry(ctx, {
      entryDate: new Date("2026-12-01"),
      description: "Initial unrestricted & restricted capital",
      lines: [
        { accountId: bankAcc.id, debitEtb: "100000", creditEtb: "0" },
        { accountId: restrictedGl.id, debitEtb: "20000", creditEtb: "0" },
        { accountId: equityAcc.id, debitEtb: "0", creditEtb: "120000" },
      ],
    });

    const customer = await prisma.customer.create({
      data: {
        organizationId: ctx.organizationId,
        name: "Blue Nile School",
        customerType: CustomerType.BUSINESS,
        phone: "+251911000001",
      },
    });

    // Step 2: Issue an UNPAID advance-billed invoice of ETB 40,000 (DR AR 40,000 / CR Unearned 40,000)
    // Spendable cash MUST still be ETB 100,000.00 (NOT 60,000!), because no cash was collected on that AR yet!
    await issueCustomerInvoice(ctx, {
      customerId: customer.id,
      issueDate: new Date("2026-12-02"),
      dueDate: new Date("2026-12-15"),
      description: "Term retainer advance invoice",
      subtotalEtb: "40000",
      taxEtb: "0",
      isAdvanceBilling: true,
    });

    let waterfall = await getSpendableCashWaterfall(ctx);
    expect(waterfall.totalCashOnBalanceSheetEtb).toBe("120000.00");
    expect(waterfall.actualUnrestrictedCashEtb).toBe("100000.00");
    expect(waterfall.restrictedFundsEtb).toBe("20000.00");
    expect(waterfall.uncollectedAdvanceArExcludedEtb).toBe("40000.00");
    expect(waterfall.unearnedCustomerAdvancesEtb).toBe("0.00");
    expect(waterfall.trueSpendableCashEtb).toBe("100000.00");

    // Step 3: Customer also pays ETB 30,000 cash advance deposit directly (DR Bank 30k / CR Unearned 30k)
    await recordPayment(ctx, {
      idempotencyKey: "pay-adv-30000",
      cashAccountId: bankCashAccount.id,
      customerId: customer.id,
      amountEtb: "30000",
      receivedAt: new Date("2026-12-03"),
      paymentMethod: "BANK_TRANSFER",
    });

    // Step 4: Record paid service expense ETB 15,000 with 3% WHT (450 WHT withheld -> Cash -14,550, Tax Payable +450)
    await recordExpense(ctx, {
      vendorName: "Creative Studio",
      description: "Design work",
      amountEtb: "15000",
      whtRatePercent: "3",
      whtWithheldEtb: "450",
      categoryAccountId: rentAcc.id,
      cashAccountId: bankCashAccount.id,
      expenseDate: new Date("2026-12-04"),
      status: "PAID",
    });

    // Step 5: Record tutor/staff payable accrual ETB 6,000 + committed unpaid office bill ETB 4,000
    await postJournalEntry(ctx, {
      entryDate: new Date("2026-12-05"),
      description: "Accrued tutor payable",
      lines: [
        { accountId: ddcAcc.id, debitEtb: "6000", creditEtb: "0" },
        { accountId: accruedPayAcc.id, debitEtb: "0", creditEtb: "6000" },
      ],
    });
    await recordExpense(ctx, {
      vendorName: "Ethio Telecom",
      description: "Committed unpaid fiber internet bill",
      amountEtb: "4000",
      categoryAccountId: rentAcc.id,
      expenseDate: new Date("2026-12-06"),
      status: "COMMITTED",
    });

    // Check every bucket manually:
    // Unrestricted cash = 100,000 + 30,000 - 14,550 = 115,450.00
    // Restricted funds (1030) = 20,000.00 (excluded cleanly, total BS cash = 135,450.00)
    // Unearned cash advances = GL Unearned (70,000) - Uncollected Advance Invoice AR (40,000) = 30,000.00
    // Tax liabilities (2030) = 450.00
    // Tutor/employee payables (2020) = 6,000.00
    // Other committed unpaid bills = 4,000.00
    // True Spendable Cash = 115,450 - 30,000 - 450 - 6,000 - 4,000 = 75,000.00
    waterfall = await getSpendableCashWaterfall(ctx);
    expect(waterfall.actualUnrestrictedCashEtb).toBe("115450.00");
    expect(waterfall.restrictedFundsEtb).toBe("20000.00");
    expect(waterfall.unearnedCustomerAdvancesEtb).toBe("30000.00");
    expect(waterfall.taxLiabilitiesEtb).toBe("450.00");
    expect(waterfall.tutorAndEmployeePayablesEtb).toBe("6000.00");
    expect(waterfall.otherCommittedPaymentsEtb).toBe("4000.00");
    expect(waterfall.trueSpendableCashEtb).toBe("75000.00");
    expect(unearnedAcc).toBeDefined();
  });
});
