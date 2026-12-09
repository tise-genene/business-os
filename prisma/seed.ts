import {
  Jurisdiction,
  RegulatoryClassification,
  ReviewStatus,
  TaxCalculationMethod,
  TaxpayerCategory,
} from "@prisma/client";
import { prisma } from "../src/lib/db";
import { sha256Hex } from "../src/lib/crypto";
import { seedInitialRegulatorySources } from "../src/modules/regulatory/registry";

async function seedPendingEthiopianTaxReferences() {
  const mojSource = await prisma.regulatorySource.findFirst({
    where: {
      officialWebsiteUrl: { contains: "justice.gov.et" },
    },
  });
  const mofSource = await prisma.regulatorySource.findFirst({
    where: {
      officialWebsiteUrl: { contains: "mofed.gov.et" },
    },
  });

  const whtSource = mojSource ?? mofSource;
  if (!whtSource) return;

  const whtText = [
    "Federal Income Tax Proclamation No. 979/2016 as amended by Income Tax (Amendment) Proclamation No. 1395/2025.",
    "Article 88 / Domestic Withholding Tax on Payments:",
    "1. A body (including a PLC) making payments for the supply of services in Ethiopia exceeding ETB 10,000 in a single transaction/contract shall withhold 3% tax if the supplier provides a valid TIN and renewed business license.",
    "2. Payments for the domestic supply of goods exceeding ETB 20,000 are subject to 3% withholding tax.",
    "3. Where the supplier fails to provide a valid TIN and business license, the withholding agent must withhold 30% tax on the gross payment.",
  ].join("\n");

  const whtHash = sha256Hex(whtText);
  let whtDoc = await prisma.regulatoryDocument.findFirst({
    where: { sourceId: whtSource.id, contentHash: whtHash },
  });

  if (!whtDoc) {
    whtDoc = await prisma.regulatoryDocument.create({
      data: {
        sourceId: whtSource.id,
        documentIdentifier: "Proclamation No. 979/2016 & Amendment No. 1395/2025",
        title: "Federal Income Tax Proclamation & 2025 Amendment (Withholding Tax)",
        jurisdiction: Jurisdiction.FEDERAL,
        taxCategory: "WITHHOLDING_TAX",
        documentType: RegulatoryClassification.AMENDMENT,
        effectiveDate: new Date("2025-07-08"),
        originalUrl: "https://justice.gov.et/",
        contentHash: whtHash,
        extractedText: whtText,
        reviewStatus: ReviewStatus.PENDING,
      },
    });
  }

  const whtRules = [
    {
      ruleCode: "ET_WHT_SERVICES_TIN_3PCT",
      name: "Domestic Services Withholding Tax (3% with TIN & License, >= 10,000 ETB)",
      taxCategory: "WITHHOLDING_TAX",
      taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
      calculationMethod: TaxCalculationMethod.PERCENTAGE,
      ratePercent: "3.0000",
      thresholdEtb: "10000.0000",
      effectiveFrom: new Date("2025-07-08"),
      notes: "Applies to bodies/PLCs paying >= 10,000 ETB for services with valid TIN & license. Requires reviewer approval.",
    },
    {
      ruleCode: "ET_WHT_NO_TIN_30PCT",
      name: "Non-TIN / Unlicensed Supplier Withholding Tax (30%)",
      taxCategory: "WITHHOLDING_TAX",
      taxpayerCategory: TaxpayerCategory.VAT_REGISTERED,
      calculationMethod: TaxCalculationMethod.PERCENTAGE,
      ratePercent: "30.0000",
      thresholdEtb: "0.0000",
      effectiveFrom: new Date("2025-07-08"),
      notes: "Penal 30% WHT when supplier fails to provide valid TIN and business license. Requires reviewer approval.",
    },
  ];

  for (const r of whtRules) {
    const exists = await prisma.taxRule.findUnique({
      where: {
        ruleCode_effectiveFrom: {
          ruleCode: r.ruleCode,
          effectiveFrom: r.effectiveFrom,
        },
      },
    });
    if (!exists) {
      await prisma.taxRule.create({
        data: {
          documentId: whtDoc.id,
          ...r,
          approvalStatus: ReviewStatus.PENDING,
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
  await seedPendingEthiopianTaxReferences();
  console.log("Seeded initial Ethiopian regulatory sources and pending tax reference rules.");
}

main()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
