# Data Model — Eagle Pathway Business OS

All timestamps are stored in canonical UTC (`TIMESTAMPTZ` / `DateTime`). Calendar dates (e.g. `effectiveDate`, `issueDate`) use `DATE` or UTC midnight dates, formatted at the UI/reporting layer in Gregorian and/or Ethiopian Calendar. Monetary amounts use `DECIMAL(19, 4)` in ETB.

---

## 1. Organization, Identity & Audit (Phase 1 — Implemented)

- **`User`**: `id`, `email` (unique), `passwordHash`, `fullName`, `isActive`, `createdAt`, `updatedAt`.
- **`Session`**: `id`, `userId`, `tokenHash` (unique), `activeOrganizationId` (nullable), `expiresAt`, `ipAddress`, `userAgent`, `createdAt`.
- **`Organization`**: `id`, `name`, `slug` (unique), `legalName`, `tinNumber` (nullable), `taxpayerCategory` (`UNSPECIFIED | VAT_REGISTERED | TOT_APPLICABLE | EXEMPT`), `fiscalYearStartMonth` (default 7 for Hamle / July), `baseCurrency` (`ETB`), `calendarPreference` (`ETHIOPIAN_AND_GREGORIAN`), `createdAt`, `updatedAt`.
- **`Role`**: `id`, `organizationId` (nullable for system template roles, or scoped per organization), `key`, `name`, `description`, `permissions` (`String[]`), `isSystem`, `createdAt`. Unique `(organizationId, key)`.
- **`Membership`**: `id`, `organizationId`, `userId`, `roleId`, `status` (`ACTIVE | INVITED | SUSPENDED`), `joinedAt`, `createdAt`, `updatedAt`. Unique `(organizationId, userId)`.
- **`AuditEvent`**: Append-only log: `id`, `organizationId` (nullable for pre-org auth events), `actorUserId`, `action` (e.g., `org.created`, `member.role_assigned`, `regulatory.source_verified`), `entityType`, `entityId`, `metadata` (JSONB), `ipAddress`, `createdAt`.

---

## 2. Generic Business Operations (Multi-Industry — Implemented)

- **`Customer`**: `organizationId`, `name`, `customerType` (`BUSINESS | INDIVIDUAL`), `contactPerson`, `phone`, `email`, `tinNumber`, `address`, `preferredLanguage`, `status`.
- **`Payee`**: `organizationId`, `fullName`, `payeeType` (`EMPLOYEE | CONTRACTOR | AGENT`), `roleTitle`, `phone`, `email`, `tinNumber`, `bankName`, `bankAccountNumber`, `status`.
- **`PayoutPolicy`**: `organizationId`, `name`, `calculationType` (`PERCENTAGE_SPLIT | FIXED_FEE`), `companySharePercent`, `payeeSharePercent`, `fixedPayeeAmountEtb`, `effectiveFrom`, `effectiveTo`, `isActive`.
- **`Contract`**: `organizationId`, `customerId`, `payeeId` (nullable), `payoutPolicyId` (nullable), `title`, `unitLabel`, `unitPriceEtb`, `billingModel` (`PREPAID_DEFERRED | ON_DELIVERY | MILESTONE_RETAINER`), `effectiveFrom`, `effectiveTo`, `status`.
- **`DeliveryRecord`**: `organizationId`, `contractId`, `scheduledDate`, `quantity`, `notes`, `status` (`SCHEDULED | COMPLETED | CANCELLED`), `verifiedByUserId`, `completedAt`, `journalEntryId`.
- **`PayeeAccrual`**: `organizationId`, `payeeId`, `deliveryRecordId` (unique nullable), `payoutPolicyId`, `grossValueEtb`, `companyMarginEtb`, `payableEtb`, `whtWithheldEtb`, `status` (`ACCRUED | APPROVED | PAID | REVERSED`).

---

## 3. Financial Management & Double-Entry Accounting (Phase 2–3 — Planned)

- **`CashAccount`**: `organizationId`, `name`, `accountType` (`BANK | CASH | MOBILE_MONEY`), `institutionName`, `accountNumberMasked`, `glAccountId`, `isActive`.
- **`CustomerInvoice`**: `organizationId`, `invoiceNumber` (unique per org), `guardianId`, `studentId`, `issueDate`, `dueDate`, `subtotalEtb`, `taxEtb`, `totalEtb`, `status` (`DRAFT | ISSUED | PARTIALLY_PAID | PAID | VOID`).
- **`Payment`**: `organizationId`, `idempotencyKey` (unique per org), `cashAccountId`, `guardianId`, `amountEtb`, `receivedAt`, `paymentMethod`, `referenceNumber`, `status` (`RECORDED | ALLOCATED | REVERSED`).
- **`PaymentAllocation`**: `organizationId`, `paymentId`, `invoiceId` (nullable if advance/unearned credit), `amountEtb`.
- **`CommissionPolicy`**: `organizationId`, `name`, `calculationType` (`PERCENTAGE_SPLIT | FIXED_TUTOR_RATE | TIERED`), `companySharePercent`, `tutorSharePercent`, `effectiveFrom`, `effectiveTo`, `isActive`.
- **`TutorCompensation`**: `organizationId`, `tutorId`, `lessonId`, `grossLessonValueEtb`, `commissionEarnedEtb`, `tutorPayableEtb`, `whtWithheldEtb`, `status` (`ACCRUED | APPROVED | PAID | REVERSED`), `payoutBatchId`.
- **`Expense`**: `organizationId`, `vendorName`, `categoryAccountId`, `cashAccountId`, `expenseDate`, `amountEtb`, `taxEtb`, `status` (`DRAFT | APPROVED | PAID | VOID`), `receiptDocumentId`.
- **`Account` (Chart of Accounts)**: `organizationId`, `code` (unique per org), `name`, `type` (`ASSET | LIABILITY | EQUITY | REVENUE | EXPENSE`), `normalBalance` (`DEBIT | CREDIT`), `parentAccountId`, `isSystem`, `isActive`.
- **`JournalEntry`**: `organizationId`, `entryNumber`, `entryDate`, `description`, `sourceType`, `sourceId`, `status` (`DRAFT | POSTED | REVERSED`), `postedByUserId`, `postedAt`, `reversesEntryId` (unique nullable).
- **`JournalEntryLine`**: `organizationId`, `journalEntryId`, `accountId`, `debitEtb`, `creditEtb`, `description`, `dimensionStudentId`, `dimensionTutorId`.
  - **Constraint**: `debitEtb >= 0`, `creditEtb >= 0`, `(debitEtb > 0 XOR creditEtb > 0)`, and for any `POSTED` entry `SUM(debitEtb) == SUM(creditEtb)`.

---

## 4. Ethiopian Regulatory Intelligence & Tax (Phase 1 Registry + Phase 4 Full Pipeline)

### Implemented in Phase 1 Foundation

- **`RegulatorySource`**:
  - `id`, `name`, `organizationName`, `sourceType` (`WEBSITE | TELEGRAM_CHANNEL | LEGAL_REPOSITORY | API_FEED`), `officialWebsiteUrl`, `telegramChannelUrl`, `telegramHandle`, `jurisdiction` (`FEDERAL | ADDIS_ABABA | OROMIA | OTHER_REGIONAL`), `topics` (`String[]`), `authorityLevel` (`PRIMARY_LEGISLATION | REVENUE_AUTHORITY | MINISTRY_GUIDANCE | REGIONAL_BUREAU`), `verificationStatus` (`UNVERIFIED | VERIFIED | SUSPENDED | REJECTED`), `verifiedByUserId`, `verifiedAt`, `verificationNotes`, `monitoringFrequencyMinutes`, `lastSuccessfulCheckAt`, `isActive`, `createdAt`, `updatedAt`.
- **`SourceCheckRun`**:
  - `id`, `sourceId`, `startedAt`, `finishedAt`, `status` (`RUNNING | SUCCEEDED | FAILED | PARTIAL`), `itemsDiscovered`, `itemsNew`, `errorMessage`.
- **`IngestedAnnouncement`**:
  - `id`, `sourceId`, `externalMessageId`, `sourceUrl`, `publishedAt`, `rawText`, `language` (`AMHARIC | ENGLISH | BILINGUAL | UNKNOWN`), `contentHash` (SHA-256), `attachmentUrls` (`String[]`), `classification` (`PROCLAMATION | REGULATION | DIRECTIVE | AMENDMENT | DRAFT_LEGISLATION | OFFICIAL_ANNOUNCEMENT | FILING_INSTRUCTION | TAX_DEADLINE | ADMINISTRATIVE_NOTICE | EDUCATIONAL_GUIDANCE | GENERAL_NEWS | UNCLASSIFIED`), `pipelineStage` (`DISCOVERED | INGESTED | EXTRACTED | CLASSIFIED | PENDING_REVIEW | APPROVED | REJECTED | FAILED`), `reviewStatus` (`PENDING | APPROVED | REJECTED | NEEDS_LEGAL_COUNSEL`), `reviewedByUserId`, `reviewedAt`, `reviewNotes`, `createdAt`, `updatedAt`.
  - Unique constraint on `(sourceId, externalMessageId)` where `externalMessageId` is present, plus index on `contentHash`.
- **`RegulatoryDocument`**:
  - `id`, `announcementId` (nullable), `sourceId`, `documentIdentifier`, `title`, `jurisdiction`, `taxCategory`, `documentType`, `publicationDate`, `effectiveDate`, `expiryDate`, `storageKey`, `originalUrl`, `mimeType`, `contentHash`, `extractedText`, `versionNumber`, `supersedesDocumentId`, `reviewStatus` (`PENDING | APPROVED | REJECTED`), `reviewedByUserId`, `reviewedAt`, `reviewNotes`, `createdAt`, `updatedAt`.

### Planned in Phase 4

- **`LegalProvision`**: Article/section chunks with FTS (`tsvector`) + `pgvector` embeddings for cited retrieval.
- **`TaxRule`**: Effective-dated calculation rule linked to `RegulatoryDocument` + `LegalProvision`, `taxpayerCategory`, `rate`/`formula`, `approvalStatus` (only `APPROVED` rules executable).
- **`TaxPeriod`**: Organization-scoped filing periods (monthly VAT/WHT/PAYE, annual profit tax) with Ethiopian fiscal calendar labels.
- **`RegulatoryAlert`**: Prioritized (`CRITICAL | HIGH | NORMAL | INFORMATIONAL`) notifications routed to organization dashboards and future Telegram/email channels.
