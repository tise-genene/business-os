-- CreateEnum
CREATE TYPE "LegalEntityType" AS ENUM ('PLC', 'SHARE_COMPANY', 'SOLE_PROPRIETOR', 'NGO', 'GOVERNMENT', 'OTHER');

-- CreateEnum
CREATE TYPE "TaxTransactionScope" AS ENUM ('ANY', 'GOODS', 'SERVICES');

-- CreateEnum
CREATE TYPE "ThresholdOperator" AS ENUM ('GT', 'GTE');

-- CreateEnum
CREATE TYPE "LegalInterpretationStatus" AS ENUM ('VERIFIED_STATUTORY', 'UNRESOLVED_PROFESSIONAL_REVIEW', 'PROVISIONAL_GUIDANCE');

-- CreateEnum
CREATE TYPE "SupplierWhtStatus" AS ENUM ('UNKNOWN', 'TIN_AND_LICENSE', 'NO_TIN_OR_LICENSE', 'EXEMPT_MICRO_OR_GOV');

-- CreateEnum
CREATE TYPE "WhtSupplyType" AS ENUM ('SERVICES', 'GOODS', 'EXEMPT_NON_WHT');

-- CreateEnum
CREATE TYPE "TransactionClassification" AS ENUM ('UNCERTAIN', 'CUSTOMER_RECEIPT', 'SUPPLIER_PAYMENT', 'INTERNAL_TRANSFER', 'LOAN_PROCEEDS', 'LOAN_REPAYMENT', 'OWNER_CONTRIBUTION', 'OWNER_WITHDRAWAL', 'CUSTOMER_REFUND', 'SUPPLIER_REFUND', 'TUTOR_OR_CONTRACTOR_PAYOUT', 'PAYROLL', 'BANK_CHARGE');

-- AlterEnum
ALTER TYPE "ExpenseStatus" ADD VALUE 'COMMITTED';

-- AlterEnum
ALTER TYPE "InboxItemStatus" ADD VALUE 'RECONCILED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "WhtComplianceStatus" ADD VALUE 'EXEMPT_SUPPLIER_OR_NON_AGENT';
ALTER TYPE "WhtComplianceStatus" ADD VALUE 'UNRESOLVED_REVIEW';

-- AlterTable
ALTER TABLE "CashAccount" ADD COLUMN     "isRestricted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "restrictionReason" TEXT;

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "supplierStatus" "SupplierWhtStatus" NOT NULL DEFAULT 'UNKNOWN',
ADD COLUMN     "supplyType" "WhtSupplyType" NOT NULL DEFAULT 'SERVICES',
ADD COLUMN     "whtRuleId" TEXT;

-- AlterTable
ALTER TABLE "InboxTransaction" ADD COLUMN     "classification" "TransactionClassification" NOT NULL DEFAULT 'UNCERTAIN',
ADD COLUMN     "classificationConfidence" DECIMAL(5,4) NOT NULL DEFAULT 0,
ADD COLUMN     "classificationReason" TEXT,
ADD COLUMN     "matchConfidence" DECIMAL(5,4),
ADD COLUMN     "matchReasons" TEXT[],
ADD COLUMN     "matchedEntityId" TEXT,
ADD COLUMN     "matchedEntityType" TEXT,
ADD COLUMN     "rawPayloadHash" TEXT,
ADD COLUMN     "whtRuleId" TEXT;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "isWithholdingAgent" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "legalEntityType" "LegalEntityType" NOT NULL DEFAULT 'PLC';

-- AlterTable
ALTER TABLE "TaxRule" ADD COLUMN     "boundaryNote" TEXT,
ADD COLUMN     "legalInterpretationStatus" "LegalInterpretationStatus" NOT NULL DEFAULT 'VERIFIED_STATUTORY',
ADD COLUMN     "requiresSupplierTin" BOOLEAN,
ADD COLUMN     "thresholdOperator" "ThresholdOperator" NOT NULL DEFAULT 'GT',
ADD COLUMN     "transactionScope" "TaxTransactionScope" NOT NULL DEFAULT 'ANY',
ADD COLUMN     "withholdingAgentOnly" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "InboxTransaction_organizationId_classification_idx" ON "InboxTransaction"("organizationId", "classification");

-- CreateIndex
CREATE INDEX "TaxRule_taxCategory_transactionScope_effectiveFrom_idx" ON "TaxRule"("taxCategory", "transactionScope", "effectiveFrom");

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_whtRuleId_fkey" FOREIGN KEY ("whtRuleId") REFERENCES "TaxRule"("id") ON DELETE SET NULL ON UPDATE CASCADE;

