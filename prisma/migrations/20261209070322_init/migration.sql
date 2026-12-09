-- CreateEnum
CREATE TYPE "TaxpayerCategory" AS ENUM ('UNSPECIFIED', 'VAT_REGISTERED', 'TOT_APPLICABLE', 'EXEMPT');

-- CreateEnum
CREATE TYPE "CalendarPreference" AS ENUM ('ETHIOPIAN_AND_GREGORIAN', 'GREGORIAN_ONLY', 'ETHIOPIAN_ONLY');

-- CreateEnum
CREATE TYPE "MembershipStatus" AS ENUM ('ACTIVE', 'INVITED', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "RegulatorySourceType" AS ENUM ('WEBSITE', 'TELEGRAM_CHANNEL', 'LEGAL_REPOSITORY', 'API_FEED');

-- CreateEnum
CREATE TYPE "Jurisdiction" AS ENUM ('FEDERAL', 'ADDIS_ABABA', 'OROMIA', 'OTHER_REGIONAL');

-- CreateEnum
CREATE TYPE "AuthorityLevel" AS ENUM ('PRIMARY_LEGISLATION', 'REVENUE_AUTHORITY', 'MINISTRY_GUIDANCE', 'REGIONAL_BUREAU', 'CUSTOMS_AUTHORITY');

-- CreateEnum
CREATE TYPE "SourceVerificationStatus" AS ENUM ('UNVERIFIED', 'VERIFIED', 'SUSPENDED', 'REJECTED');

-- CreateEnum
CREATE TYPE "CheckRunStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED', 'PARTIAL');

-- CreateEnum
CREATE TYPE "ContentLanguage" AS ENUM ('AMHARIC', 'ENGLISH', 'BILINGUAL', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "RegulatoryClassification" AS ENUM ('PROCLAMATION', 'REGULATION', 'DIRECTIVE', 'AMENDMENT', 'DRAFT_LEGISLATION', 'OFFICIAL_ANNOUNCEMENT', 'FILING_INSTRUCTION', 'TAX_DEADLINE', 'ADMINISTRATIVE_NOTICE', 'EDUCATIONAL_GUIDANCE', 'GENERAL_NEWS', 'UNCLASSIFIED');

-- CreateEnum
CREATE TYPE "PipelineStage" AS ENUM ('DISCOVERED', 'INGESTED', 'EXTRACTED', 'CLASSIFIED', 'DEDUPLICATED', 'SOURCE_VERIFIED', 'PENDING_REVIEW', 'APPROVED', 'REJECTED', 'FAILED');

-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'NEEDS_LEGAL_COUNSEL');

-- CreateEnum
CREATE TYPE "AlertSeverity" AS ENUM ('CRITICAL', 'HIGH', 'NORMAL', 'INFORMATIONAL');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Organization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "legalName" TEXT,
    "tinNumber" TEXT,
    "taxpayerCategory" "TaxpayerCategory" NOT NULL DEFAULT 'UNSPECIFIED',
    "fiscalYearStartMonth" INTEGER NOT NULL DEFAULT 7,
    "baseCurrency" TEXT NOT NULL DEFAULT 'ETB',
    "calendarPreference" "CalendarPreference" NOT NULL DEFAULT 'ETHIOPIAN_AND_GREGORIAN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "permissions" TEXT[],
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "status" "MembershipStatus" NOT NULL DEFAULT 'ACTIVE',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "activeOrganizationId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "actorUserId" TEXT,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "metadata" JSONB NOT NULL,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegulatorySource" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "organizationName" TEXT NOT NULL,
    "sourceType" "RegulatorySourceType" NOT NULL,
    "officialWebsiteUrl" TEXT,
    "telegramChannelUrl" TEXT,
    "telegramHandle" TEXT,
    "jurisdiction" "Jurisdiction" NOT NULL,
    "topics" TEXT[],
    "authorityLevel" "AuthorityLevel" NOT NULL,
    "verificationStatus" "SourceVerificationStatus" NOT NULL DEFAULT 'UNVERIFIED',
    "verifiedByUserId" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "verificationNotes" TEXT,
    "monitoringFrequencyMinutes" INTEGER NOT NULL DEFAULT 360,
    "lastSuccessfulCheckAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegulatorySource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceCheckRun" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "status" "CheckRunStatus" NOT NULL DEFAULT 'RUNNING',
    "itemsDiscovered" INTEGER NOT NULL DEFAULT 0,
    "itemsNew" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,

    CONSTRAINT "SourceCheckRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IngestedAnnouncement" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "externalMessageId" TEXT,
    "sourceUrl" TEXT,
    "publishedAt" TIMESTAMP(3),
    "rawText" TEXT NOT NULL,
    "language" "ContentLanguage" NOT NULL DEFAULT 'UNKNOWN',
    "contentHash" TEXT NOT NULL,
    "attachmentUrls" TEXT[],
    "classification" "RegulatoryClassification" NOT NULL DEFAULT 'UNCLASSIFIED',
    "pipelineStage" "PipelineStage" NOT NULL DEFAULT 'DISCOVERED',
    "reviewStatus" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNotes" TEXT,
    "aiSummary" TEXT,
    "detectedReferences" TEXT[],
    "affectedTaxCategories" TEXT[],
    "severity" "AlertSeverity" NOT NULL DEFAULT 'NORMAL',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IngestedAnnouncement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegulatoryDocument" (
    "id" TEXT NOT NULL,
    "announcementId" TEXT,
    "sourceId" TEXT NOT NULL,
    "documentIdentifier" TEXT,
    "title" TEXT NOT NULL,
    "jurisdiction" "Jurisdiction" NOT NULL,
    "taxCategory" TEXT NOT NULL,
    "documentType" "RegulatoryClassification" NOT NULL,
    "publicationDate" TIMESTAMP(3),
    "effectiveDate" TIMESTAMP(3),
    "expiryDate" TIMESTAMP(3),
    "storageKey" TEXT,
    "originalUrl" TEXT,
    "mimeType" TEXT,
    "contentHash" TEXT NOT NULL,
    "extractedText" TEXT,
    "versionNumber" INTEGER NOT NULL DEFAULT 1,
    "supersedesDocumentId" TEXT,
    "reviewStatus" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegulatoryDocument_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Organization_slug_key" ON "Organization"("slug");

-- CreateIndex
CREATE INDEX "Role_organizationId_idx" ON "Role"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "Role_organizationId_key_key" ON "Role"("organizationId", "key");

-- CreateIndex
CREATE INDEX "Membership_userId_idx" ON "Membership"("userId");

-- CreateIndex
CREATE INDEX "Membership_organizationId_status_idx" ON "Membership"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_organizationId_userId_key" ON "Membership"("organizationId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "AuditEvent_organizationId_createdAt_idx" ON "AuditEvent"("organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditEvent_entityType_entityId_idx" ON "AuditEvent"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditEvent_actorUserId_createdAt_idx" ON "AuditEvent"("actorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "RegulatorySource_verificationStatus_isActive_idx" ON "RegulatorySource"("verificationStatus", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "RegulatorySource_name_sourceType_key" ON "RegulatorySource"("name", "sourceType");

-- CreateIndex
CREATE INDEX "SourceCheckRun_sourceId_startedAt_idx" ON "SourceCheckRun"("sourceId", "startedAt");

-- CreateIndex
CREATE INDEX "IngestedAnnouncement_contentHash_idx" ON "IngestedAnnouncement"("contentHash");

-- CreateIndex
CREATE INDEX "IngestedAnnouncement_reviewStatus_createdAt_idx" ON "IngestedAnnouncement"("reviewStatus", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "IngestedAnnouncement_sourceId_externalMessageId_key" ON "IngestedAnnouncement"("sourceId", "externalMessageId");

-- CreateIndex
CREATE INDEX "RegulatoryDocument_reviewStatus_effectiveDate_idx" ON "RegulatoryDocument"("reviewStatus", "effectiveDate");

-- CreateIndex
CREATE INDEX "RegulatoryDocument_documentIdentifier_idx" ON "RegulatoryDocument"("documentIdentifier");

-- CreateIndex
CREATE UNIQUE INDEX "RegulatoryDocument_sourceId_contentHash_versionNumber_key" ON "RegulatoryDocument"("sourceId", "contentHash", "versionNumber");

-- AddForeignKey
ALTER TABLE "Role" ADD CONSTRAINT "Role_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_activeOrganizationId_fkey" FOREIGN KEY ("activeOrganizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatorySource" ADD CONSTRAINT "RegulatorySource_verifiedByUserId_fkey" FOREIGN KEY ("verifiedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SourceCheckRun" ADD CONSTRAINT "SourceCheckRun_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "RegulatorySource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestedAnnouncement" ADD CONSTRAINT "IngestedAnnouncement_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "RegulatorySource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IngestedAnnouncement" ADD CONSTRAINT "IngestedAnnouncement_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatoryDocument" ADD CONSTRAINT "RegulatoryDocument_announcementId_fkey" FOREIGN KEY ("announcementId") REFERENCES "IngestedAnnouncement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatoryDocument" ADD CONSTRAINT "RegulatoryDocument_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "RegulatorySource"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatoryDocument" ADD CONSTRAINT "RegulatoryDocument_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegulatoryDocument" ADD CONSTRAINT "RegulatoryDocument_supersedesDocumentId_fkey" FOREIGN KEY ("supersedesDocumentId") REFERENCES "RegulatoryDocument"("id") ON DELETE SET NULL ON UPDATE CASCADE;
