-- CreateEnum
CREATE TYPE "WhtComplianceStatus" AS ENUM ('NOT_APPLICABLE', 'WITHHELD_COMPLIANT', 'PAID_GROSS_WHT_GAP', 'MISSING_TIN_30_RISK');

-- CreateEnum
CREATE TYPE "InboxSourceChannel" AS ENUM ('CBE_SMS', 'TELEBIRR_SMS', 'BANK_CSV', 'RECEIPT_TEXT', 'COPILOT_PROPOSAL');

-- CreateEnum
CREATE TYPE "InboxDirection" AS ENUM ('INFLOW', 'OUTFLOW');

-- CreateEnum
CREATE TYPE "InboxItemStatus" AS ENUM ('PENDING_REVIEW', 'POSTED', 'IGNORED');

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "idempotencyKey" TEXT,
ADD COLUMN     "netPaidEtb" DECIMAL(19,4) NOT NULL DEFAULT 0,
ADD COLUMN     "receiptReference" TEXT,
ADD COLUMN     "supplierTin" TEXT,
ADD COLUMN     "whtComplianceStatus" "WhtComplianceStatus" NOT NULL DEFAULT 'NOT_APPLICABLE',
ADD COLUMN     "whtRatePercent" DECIMAL(7,4) NOT NULL DEFAULT 0,
ADD COLUMN     "whtWithheldEtb" DECIMAL(19,4) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "InboxTransaction" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "sourceChannel" "InboxSourceChannel" NOT NULL,
    "rawContent" TEXT NOT NULL,
    "externalRef" TEXT,
    "direction" "InboxDirection" NOT NULL,
    "counterpartyName" TEXT NOT NULL,
    "amountEtb" DECIMAL(19,4) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "suggestedCategoryRole" TEXT NOT NULL DEFAULT 'OPERATING_EXPENSE',
    "whtFlag" TEXT NOT NULL DEFAULT 'NONE',
    "suggestedWht3Etb" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "suggestedWht30Etb" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "whtComplianceNote" TEXT,
    "status" "InboxItemStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "postedJournalEntryId" TEXT,
    "createdByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InboxTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InboxTransaction_organizationId_status_createdAt_idx" ON "InboxTransaction"("organizationId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InboxTransaction_organizationId_externalRef_key" ON "InboxTransaction"("organizationId", "externalRef");

-- CreateIndex
CREATE INDEX "Expense_organizationId_whtComplianceStatus_idx" ON "Expense"("organizationId", "whtComplianceStatus");

-- CreateIndex
CREATE UNIQUE INDEX "Expense_organizationId_idempotencyKey_key" ON "Expense"("organizationId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "InboxTransaction" ADD CONSTRAINT "InboxTransaction_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

