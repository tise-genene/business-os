-- CreateEnum
CREATE TYPE "IndustryType" AS ENUM ('GENERAL_SERVICES', 'CONSULTING_AGENCY', 'TRADING_RETAIL', 'TECHNOLOGY_SAAS', 'EDUCATION_SERVICES', 'HEALTHCARE', 'MANUFACTURING', 'OTHER');

-- CreateEnum
CREATE TYPE "CustomerType" AS ENUM ('BUSINESS', 'INDIVIDUAL');

-- CreateEnum
CREATE TYPE "CustomerStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "PayeeType" AS ENUM ('EMPLOYEE', 'CONTRACTOR', 'AGENT');

-- CreateEnum
CREATE TYPE "PayeeStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ContractStatus" AS ENUM ('ACTIVE', 'PAUSED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('SCHEDULED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PayoutCalculationType" AS ENUM ('PERCENTAGE_SPLIT', 'FIXED_FEE');

-- CreateEnum
CREATE TYPE "AccrualStatus" AS ENUM ('ACCRUED', 'APPROVED', 'PAID', 'REVERSED');

-- (BillingModel replaced after TutoringArrangement is dropped)

-- DropForeignKey
ALTER TABLE "AttendanceRecord" DROP CONSTRAINT "AttendanceRecord_lessonId_fkey";

-- DropForeignKey
ALTER TABLE "AttendanceRecord" DROP CONSTRAINT "AttendanceRecord_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "AttendanceRecord" DROP CONSTRAINT "AttendanceRecord_verifiedByUserId_fkey";

-- DropForeignKey
ALTER TABLE "CommissionPolicy" DROP CONSTRAINT "CommissionPolicy_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "CustomerInvoice" DROP CONSTRAINT "CustomerInvoice_guardianId_fkey";

-- DropForeignKey
ALTER TABLE "CustomerInvoice" DROP CONSTRAINT "CustomerInvoice_studentId_fkey";

-- DropForeignKey
ALTER TABLE "Guardian" DROP CONSTRAINT "Guardian_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "Lesson" DROP CONSTRAINT "Lesson_arrangementId_fkey";

-- DropForeignKey
ALTER TABLE "Lesson" DROP CONSTRAINT "Lesson_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_guardianId_fkey";

-- DropForeignKey
ALTER TABLE "Student" DROP CONSTRAINT "Student_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "StudentGuardian" DROP CONSTRAINT "StudentGuardian_guardianId_fkey";

-- DropForeignKey
ALTER TABLE "StudentGuardian" DROP CONSTRAINT "StudentGuardian_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "StudentGuardian" DROP CONSTRAINT "StudentGuardian_studentId_fkey";

-- DropForeignKey
ALTER TABLE "Tutor" DROP CONSTRAINT "Tutor_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "TutorCompensation" DROP CONSTRAINT "TutorCompensation_commissionPolicyId_fkey";

-- DropForeignKey
ALTER TABLE "TutorCompensation" DROP CONSTRAINT "TutorCompensation_lessonId_fkey";

-- DropForeignKey
ALTER TABLE "TutorCompensation" DROP CONSTRAINT "TutorCompensation_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "TutorCompensation" DROP CONSTRAINT "TutorCompensation_tutorId_fkey";

-- DropForeignKey
ALTER TABLE "TutoringArrangement" DROP CONSTRAINT "TutoringArrangement_commissionPolicyId_fkey";

-- DropForeignKey
ALTER TABLE "TutoringArrangement" DROP CONSTRAINT "TutoringArrangement_organizationId_fkey";

-- DropForeignKey
ALTER TABLE "TutoringArrangement" DROP CONSTRAINT "TutoringArrangement_studentId_fkey";

-- DropForeignKey
ALTER TABLE "TutoringArrangement" DROP CONSTRAINT "TutoringArrangement_tutorId_fkey";

-- AlterTable
ALTER TABLE "CustomerInvoice" DROP COLUMN "guardianId",
DROP COLUMN "studentId",
ADD COLUMN     "customerId" TEXT NOT NULL;

-- AlterTable
ALTER TABLE "JournalEntryLine" DROP COLUMN "dimensionStudentId",
DROP COLUMN "dimensionTutorId",
ADD COLUMN     "dimensionCustomerId" TEXT,
ADD COLUMN     "dimensionPayeeId" TEXT;

-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "industry" "IndustryType" NOT NULL DEFAULT 'GENERAL_SERVICES';

-- AlterTable
ALTER TABLE "Payment" DROP COLUMN "guardianId",
ADD COLUMN     "customerId" TEXT NOT NULL;

-- DropTable
DROP TABLE "AttendanceRecord";

-- DropTable
DROP TABLE "CommissionPolicy";

-- DropTable
DROP TABLE "Guardian";

-- DropTable
DROP TABLE "Lesson";

-- DropTable
DROP TABLE "Student";

-- DropTable
DROP TABLE "StudentGuardian";

-- DropTable
DROP TABLE "Tutor";

-- DropTable
DROP TABLE "TutorCompensation";

-- DropTable
DROP TABLE "TutoringArrangement";

-- Replace BillingModel enum cleanly
DROP TYPE "BillingModel";
CREATE TYPE "BillingModel" AS ENUM ('PREPAID_DEFERRED', 'ON_DELIVERY', 'MILESTONE_RETAINER');

-- DropEnum
DROP TYPE "ArrangementStatus";

-- DropEnum
DROP TYPE "CommissionCalculationType";

-- DropEnum
DROP TYPE "CompensationStatus";

-- DropEnum
DROP TYPE "LessonStatus";

-- DropEnum
DROP TYPE "StudentStatus";

-- DropEnum
DROP TYPE "TutorEmploymentType";

-- DropEnum
DROP TYPE "TutorStatus";

-- CreateTable
CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "customerType" "CustomerType" NOT NULL DEFAULT 'BUSINESS',
    "contactPerson" TEXT,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "tinNumber" TEXT,
    "address" TEXT,
    "preferredLanguage" TEXT NOT NULL DEFAULT 'English',
    "status" "CustomerStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payee" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "payeeType" "PayeeType" NOT NULL DEFAULT 'CONTRACTOR',
    "roleTitle" TEXT,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "tinNumber" TEXT,
    "bankName" TEXT,
    "bankAccountNumber" TEXT,
    "status" "PayeeStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayoutPolicy" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "calculationType" "PayoutCalculationType" NOT NULL DEFAULT 'PERCENTAGE_SPLIT',
    "companySharePercent" DECIMAL(7,4),
    "payeeSharePercent" DECIMAL(7,4),
    "fixedPayeeAmountEtb" DECIMAL(19,4),
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayoutPolicy_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contract" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "payeeId" TEXT,
    "payoutPolicyId" TEXT,
    "title" TEXT NOT NULL,
    "unitLabel" TEXT NOT NULL DEFAULT 'Unit',
    "unitPriceEtb" DECIMAL(19,4) NOT NULL,
    "billingModel" "BillingModel" NOT NULL DEFAULT 'PREPAID_DEFERRED',
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "status" "ContractStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Contract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DeliveryRecord" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "scheduledDate" TIMESTAMP(3) NOT NULL,
    "quantity" DECIMAL(12,4) NOT NULL DEFAULT 1,
    "notes" TEXT,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'SCHEDULED',
    "verifiedByUserId" TEXT,
    "completedAt" TIMESTAMP(3),
    "journalEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeliveryRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayeeAccrual" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "payeeId" TEXT NOT NULL,
    "deliveryRecordId" TEXT,
    "payoutPolicyId" TEXT,
    "description" TEXT NOT NULL,
    "grossValueEtb" DECIMAL(19,4) NOT NULL,
    "companyMarginEtb" DECIMAL(19,4) NOT NULL,
    "payableEtb" DECIMAL(19,4) NOT NULL,
    "whtWithheldEtb" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "status" "AccrualStatus" NOT NULL DEFAULT 'ACCRUED',
    "paidAt" TIMESTAMP(3),
    "payoutJournalEntryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayeeAccrual_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Customer_organizationId_status_name_idx" ON "Customer"("organizationId", "status", "name");

-- CreateIndex
CREATE INDEX "Payee_organizationId_status_idx" ON "Payee"("organizationId", "status");

-- CreateIndex
CREATE INDEX "PayoutPolicy_organizationId_effectiveFrom_isActive_idx" ON "PayoutPolicy"("organizationId", "effectiveFrom", "isActive");

-- CreateIndex
CREATE INDEX "Contract_organizationId_status_idx" ON "Contract"("organizationId", "status");

-- CreateIndex
CREATE INDEX "Contract_customerId_idx" ON "Contract"("customerId");

-- CreateIndex
CREATE INDEX "Contract_payeeId_idx" ON "Contract"("payeeId");

-- CreateIndex
CREATE INDEX "DeliveryRecord_organizationId_status_scheduledDate_idx" ON "DeliveryRecord"("organizationId", "status", "scheduledDate");

-- CreateIndex
CREATE INDEX "DeliveryRecord_contractId_idx" ON "DeliveryRecord"("contractId");

-- CreateIndex
CREATE UNIQUE INDEX "PayeeAccrual_deliveryRecordId_key" ON "PayeeAccrual"("deliveryRecordId");

-- CreateIndex
CREATE INDEX "PayeeAccrual_organizationId_payeeId_status_idx" ON "PayeeAccrual"("organizationId", "payeeId", "status");

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payee" ADD CONSTRAINT "Payee_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutPolicy" ADD CONSTRAINT "PayoutPolicy_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_payeeId_fkey" FOREIGN KEY ("payeeId") REFERENCES "Payee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_payoutPolicyId_fkey" FOREIGN KEY ("payoutPolicyId") REFERENCES "PayoutPolicy"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryRecord" ADD CONSTRAINT "DeliveryRecord_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryRecord" ADD CONSTRAINT "DeliveryRecord_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "Contract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeliveryRecord" ADD CONSTRAINT "DeliveryRecord_verifiedByUserId_fkey" FOREIGN KEY ("verifiedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CustomerInvoice" ADD CONSTRAINT "CustomerInvoice_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayeeAccrual" ADD CONSTRAINT "PayeeAccrual_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayeeAccrual" ADD CONSTRAINT "PayeeAccrual_payeeId_fkey" FOREIGN KEY ("payeeId") REFERENCES "Payee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayeeAccrual" ADD CONSTRAINT "PayeeAccrual_deliveryRecordId_fkey" FOREIGN KEY ("deliveryRecordId") REFERENCES "DeliveryRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayeeAccrual" ADD CONSTRAINT "PayeeAccrual_payoutPolicyId_fkey" FOREIGN KEY ("payoutPolicyId") REFERENCES "PayoutPolicy"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

