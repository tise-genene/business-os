import {
  ContentLanguage,
  Jurisdiction,
  LegalInterpretationStatus,
  RegulatoryClassification,
  ReviewStatus,
  TaxCalculationMethod,
  TaxTransactionScope,
  TaxpayerCategory,
  ThresholdOperator,
} from "@prisma/client";
import { prisma } from "../src/lib/db";
import { sha256Hex } from "../src/lib/crypto";
import { seedInitialRegulatorySources } from "../src/modules/regulatory/registry";

export async function seedVersionedEthiopianTaxRules() {
  const mojSource = await prisma.regulatorySource.findFirst({
    where: { officialWebsiteUrl: { contains: "justice.gov.et" } },
  });
  const mofSource = await prisma.regulatorySource.findFirst({
    where: { officialWebsiteUrl: { contains: "mofed.gov.et" } },
  });

  const whtSource = mojSource ?? mofSource;
  if (!whtSource) return;

  const proc979Text = [
    "Federal Income Tax Proclamation No. 979/2016 (Original pre-2025 Amendment).",
    "Article 92: Withholding Tax on Domestic Payments.",
    "1. Bodies and designated withholding agents withhold 2% on domestic supply of goods exceeding ETB 10,000 in a single transaction.",
    "2. Bodies and designated withholding agents withhold 2% on domestic supply of services exceeding ETB 3,000 in a single transaction.",
    "3. Where the supplier fails to provide a TIN and business license, 30% withholding applies.",
  ].join("\n");
  const proc979Hash = sha256Hex(proc979Text);

  let proc979Doc = await prisma.regulatoryDocument.findFirst({
    where: { sourceId: whtSource.id, contentHash: proc979Hash },
  });
  if (!proc979Doc) {
    proc979Doc = await prisma.regulatoryDocument.create({
      data: {
        sourceId: whtSource.id,
        documentIdentifier: "Proclamation No. 979/2016",
        title: "Federal Income Tax Proclamation No. 979/2016 (Historical WHT Baseline)",
        jurisdiction: Jurisdiction.FEDERAL,
        taxCategory: "WITHHOLDING_TAX",
        documentType: RegulatoryClassification.PROCLAMATION,
        effectiveDate: new Date("2016-07-08"),
        expiryDate: new Date("2025-07-06"),
        originalUrl: "https://justice.gov.et/",
        contentHash: proc979Hash,
        extractedText: proc979Text,
        reviewStatus: ReviewStatus.PENDING,
      },
    });
  }

  let proc979Provision = await prisma.legalProvision.findFirst({
    where: { documentId: proc979Doc.id, articleNumber: "92" },
  });
  if (!proc979Provision) {
    proc979Provision = await prisma.legalProvision.create({
      data: {
        documentId: proc979Doc.id,
        articleNumber: "92",
        heading: "Withholding Tax on Domestic Payments (2016–2025)",
        provisionText: proc979Text,
        language: ContentLanguage.ENGLISH,
        effectiveDate: new Date("2016-07-08"),
        expiryDate: new Date("2025-07-06"),
      },
    });
  }

  const proc1395Text = [
    "Income Tax (Amendment) Proclamation No. 1395/2025 (amending Proclamation No. 979/2016).",
    "Article 92 (Amended): Domestic Withholding Tax.",
    "1. Goods: Withholding tax of 3% applies on the supply of goods involving more than Birr 20,000 in one transaction or supply contract.",
    "2. Services: Withholding tax of 3% applies on the supply of services involving Birr 10,000 / more than Birr 10,000 in one supply contract.",
    "3. Non-TIN / Unlicensed Supplier: 30% withholding applies where the supplier fails to provide a valid TIN and business license.",
    "4. Exemptions: Micro-enterprises, government entities, and exempt bodies carved out by law/directives are excluded.",
  ].join("\n");
  const proc1395Hash = sha256Hex(proc1395Text);

  let proc1395Doc = await prisma.regulatoryDocument.findFirst({
    where: { sourceId: whtSource.id, contentHash: proc1395Hash },
  });
  if (!proc1395Doc) {
    proc1395Doc = await prisma.regulatoryDocument.create({
      data: {
        sourceId: whtSource.id,
        documentIdentifier: "Proclamation No. 1395/2025",
        title: "Income Tax (Amendment) Proclamation No. 1395/2025 (Withholding Tax)",
        jurisdiction: Jurisdiction.FEDERAL,
        taxCategory: "WITHHOLDING_TAX",
        documentType: RegulatoryClassification.AMENDMENT,
        effectiveDate: new Date("2025-07-07"),
        supersedesDocumentId: proc979Doc.id,
        versionNumber: 2,
        originalUrl: "https://justice.gov.et/",
        contentHash: proc1395Hash,
        extractedText: proc1395Text,
        reviewStatus: ReviewStatus.PENDING,
      },
    });
  }

  let proc1395Provision = await prisma.legalProvision.findFirst({
    where: { documentId: proc1395Doc.id, articleNumber: "92 (Amended)" },
  });
  if (!proc1395Provision) {
    proc1395Provision = await prisma.legalProvision.create({
      data: {
        documentId: proc1395Doc.id,
        articleNumber: "92 (Amended)",
        heading: "Revised Domestic Withholding Tax (3% / 30%)",
        provisionText: proc1395Text,
        language: ContentLanguage.ENGLISH,
        effectiveDate: new Date("2025-07-07"),
      },
    });
  }

  const whtRuleSeeds = [
    {
      documentId: proc979Doc.id,
      provisionId: proc979Provision.id,
      ruleCode: "ET_WHT_GOODS_TIN_2016",
      name: "Domestic Goods WHT (2%, > 10,000 ETB, 2016–2025)",
      taxCategory: "WITHHOLDING_TAX",
      taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
      transactionScope: TaxTransactionScope.GOODS,
      thresholdOperator: ThresholdOperator.GT,
      requiresSupplierTin: true,
      withholdingAgentOnly: true,
      legalInterpretationStatus: LegalInterpretationStatus.VERIFIED_STATUTORY,
      boundaryNote: "Strictly greater than ETB 10,000 under original Proc. 979/2016.",
      calculationMethod: TaxCalculationMethod.PERCENTAGE,
      ratePercent: "2.0000",
      thresholdEtb: "10000.0000",
      effectiveFrom: new Date("2016-07-08"),
      effectiveTo: new Date("2025-07-06"),
      notes: "Historical rule prior to Proc. 1395/2025.",
    },
    {
      documentId: proc979Doc.id,
      provisionId: proc979Provision.id,
      ruleCode: "ET_WHT_SERVICES_TIN_2016",
      name: "Domestic Services WHT (2%, > 3,000 ETB, 2016–2025)",
      taxCategory: "WITHHOLDING_TAX",
      taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
      transactionScope: TaxTransactionScope.SERVICES,
      thresholdOperator: ThresholdOperator.GT,
      requiresSupplierTin: true,
      withholdingAgentOnly: true,
      legalInterpretationStatus: LegalInterpretationStatus.VERIFIED_STATUTORY,
      boundaryNote: "Strictly greater than ETB 3,000 under original Proc. 979/2016.",
      calculationMethod: TaxCalculationMethod.PERCENTAGE,
      ratePercent: "2.0000",
      thresholdEtb: "3000.0000",
      effectiveFrom: new Date("2016-07-08"),
      effectiveTo: new Date("2025-07-06"),
      notes: "Historical rule prior to Proc. 1395/2025.",
    },
    {
      documentId: proc1395Doc.id,
      provisionId: proc1395Provision.id,
      ruleCode: "ET_WHT_GOODS_TIN_2025",
      name: "Domestic Goods WHT (3% with TIN & License, > 20,000 ETB)",
      taxCategory: "WITHHOLDING_TAX",
      taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
      transactionScope: TaxTransactionScope.GOODS,
      thresholdOperator: ThresholdOperator.GT,
      requiresSupplierTin: true,
      withholdingAgentOnly: true,
      legalInterpretationStatus: LegalInterpretationStatus.VERIFIED_STATUTORY,
      boundaryNote:
        "Applies strictly when goods supply exceeds (>) ETB 20,000 in a single transaction/contract. Exact ETB 20,000.00 is below threshold.",
      calculationMethod: TaxCalculationMethod.PERCENTAGE,
      ratePercent: "3.0000",
      thresholdEtb: "20000.0000",
      effectiveFrom: new Date("2025-07-07"),
      effectiveTo: null,
      notes: "Proclamation No. 1395/2025.",
    },
    {
      documentId: proc1395Doc.id,
      provisionId: proc1395Provision.id,
      ruleCode: "ET_WHT_SERVICES_TIN_2025",
      name: "Domestic Services WHT (3% with TIN & License, > 10,000 ETB)",
      taxCategory: "WITHHOLDING_TAX",
      taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
      transactionScope: TaxTransactionScope.SERVICES,
      thresholdOperator: ThresholdOperator.GT,
      requiresSupplierTin: true,
      withholdingAgentOnly: true,
      legalInterpretationStatus: LegalInterpretationStatus.UNRESOLVED_PROFESSIONAL_REVIEW,
      boundaryNote:
        "Statutory summaries vary between 'involving Birr 10,000' (>=) and 'more than Birr 10,000' (>); exact ETB 10,000.00 boundary and Jul 7–31, 2025 transition dates require professional tax review.",
      calculationMethod: TaxCalculationMethod.PERCENTAGE,
      ratePercent: "3.0000",
      thresholdEtb: "10000.0000",
      effectiveFrom: new Date("2025-07-07"),
      effectiveTo: null,
      notes: "Proclamation No. 1395/2025.",
    },
    {
      documentId: proc1395Doc.id,
      provisionId: proc1395Provision.id,
      ruleCode: "ET_WHT_NO_TIN_GOODS_2025",
      name: "Non-TIN / Unlicensed Goods WHT (30%, > 20,000 ETB)",
      taxCategory: "WITHHOLDING_TAX",
      taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
      transactionScope: TaxTransactionScope.GOODS,
      thresholdOperator: ThresholdOperator.GT,
      requiresSupplierTin: false,
      withholdingAgentOnly: true,
      legalInterpretationStatus: LegalInterpretationStatus.UNRESOLVED_PROFESSIONAL_REVIEW,
      boundaryNote:
        "30% penal rate applies when supplier fails to provide valid TIN & business license. Verify whether below-threshold non-TIN goods purchases also attract 30% under current MoR enforcement.",
      calculationMethod: TaxCalculationMethod.PERCENTAGE,
      ratePercent: "30.0000",
      thresholdEtb: "20000.0000",
      effectiveFrom: new Date("2025-07-07"),
      effectiveTo: null,
      notes: "Proclamation No. 1395/2025 penal WHT.",
    },
    {
      documentId: proc1395Doc.id,
      provisionId: proc1395Provision.id,
      ruleCode: "ET_WHT_NO_TIN_SERVICES_2025",
      name: "Non-TIN / Unlicensed Services WHT (30%, > 10,000 ETB)",
      taxCategory: "WITHHOLDING_TAX",
      taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
      transactionScope: TaxTransactionScope.SERVICES,
      thresholdOperator: ThresholdOperator.GT,
      requiresSupplierTin: false,
      withholdingAgentOnly: true,
      legalInterpretationStatus: LegalInterpretationStatus.UNRESOLVED_PROFESSIONAL_REVIEW,
      boundaryNote:
        "30% penal rate applies when service provider lacks valid TIN & business license. Confirm exact ETB 10,000.00 boundary and below-threshold informal payments with tax advisor.",
      calculationMethod: TaxCalculationMethod.PERCENTAGE,
      ratePercent: "30.0000",
      thresholdEtb: "10000.0000",
      effectiveFrom: new Date("2025-07-07"),
      effectiveTo: null,
      notes: "Proclamation No. 1395/2025 penal WHT.",
    },
  ];

  for (const r of whtRuleSeeds) {
    const existing = await prisma.taxRule.findUnique({
      where: {
        ruleCode_effectiveFrom: {
          ruleCode: r.ruleCode,
          effectiveFrom: r.effectiveFrom,
        },
      },
    });
    if (!existing) {
      await prisma.taxRule.create({
        data: {
          ...r,
          approvalStatus: ReviewStatus.PENDING,
        },
      });
    } else {
      await prisma.taxRule.update({
        where: { id: existing.id },
        data: {
          transactionScope: r.transactionScope,
          thresholdOperator: r.thresholdOperator,
          requiresSupplierTin: r.requiresSupplierTin,
          withholdingAgentOnly: r.withholdingAgentOnly,
          legalInterpretationStatus: r.legalInterpretationStatus,
          boundaryNote: r.boundaryNote,
        },
      });
    }
  }

  const vatSource = mofSource ?? mojSource;
  if (!vatSource) return;

  const vatText = [
    "Value Added Tax Proclamation No. 1341/2024 (repealing Proclamation No. 285/2002).",
    "Standard VAT rate is 15% on taxable supplies of goods and services by VAT-registered persons.",
    "Mandatory VAT registration threshold is ETB 2,000,000 in taxable turnover over a 12-month period.",
  ].join("\n");
  const vatHash = sha256Hex(vatText);

  let vatDoc = await prisma.regulatoryDocument.findFirst({
    where: { sourceId: vatSource.id, contentHash: vatHash },
  });
  if (!vatDoc) {
    vatDoc = await prisma.regulatoryDocument.create({
      data: {
        sourceId: vatSource.id,
        documentIdentifier: "Proclamation No. 1341/2024",
        title: "Ethiopian Value Added Tax (VAT) Proclamation No. 1341/2024",
        jurisdiction: Jurisdiction.FEDERAL,
        taxCategory: "VAT",
        documentType: RegulatoryClassification.PROCLAMATION,
        effectiveDate: new Date("2024-08-01"),
        originalUrl: "https://www.mofed.gov.et/",
        contentHash: vatHash,
        extractedText: vatText,
        reviewStatus: ReviewStatus.PENDING,
      },
    });
  }

  const vatExists = await prisma.taxRule.findUnique({
    where: {
      ruleCode_effectiveFrom: {
        ruleCode: "ET_VAT_STANDARD_15PCT",
        effectiveFrom: new Date("2024-08-01"),
      },
    },
  });
  if (!vatExists) {
    await prisma.taxRule.create({
      data: {
        documentId: vatDoc.id,
        ruleCode: "ET_VAT_STANDARD_15PCT",
        name: "Standard Value Added Tax (15%, Turnover > 2,000,000 ETB)",
        taxCategory: "VAT",
        taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
        transactionScope: TaxTransactionScope.ANY,
        thresholdOperator: ThresholdOperator.GT,
        legalInterpretationStatus: LegalInterpretationStatus.VERIFIED_STATUTORY,
        calculationMethod: TaxCalculationMethod.PERCENTAGE,
        ratePercent: "15.0000",
        thresholdEtb: "2000000.0000",
        effectiveFrom: new Date("2024-08-01"),
        approvalStatus: ReviewStatus.PENDING,
        notes: "Standard 15% VAT on taxable supplies by VAT-registered suppliers. Requires reviewer approval.",
      },
    });
  }
}

async function main() {
  await seedInitialRegulatorySources();
  await seedVersionedEthiopianTaxRules();
  console.log("Seeded Ethiopian regulatory sources and versioned tax rules.");
}

if (require.main === module) {
  main()
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await prisma.$disconnect();
    });
}
