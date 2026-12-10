# Universal Business OS — Architecture Audit, Target Design & Migration Plan

## 1. Evidence-Based Audit of Existing Architecture

Inspection of the codebase shows that Phase 3 (`20261209081000_generalize_generic_business_os`) began renaming `Student`/`Tutor`/`Lesson` tables to `Customer`/`Payee`/`Contract`/`DeliveryRecord`, **but significant Eagle Pathway & education-specific assumptions remain embedded in the core**:

### A. Brand & Identity Coupling
- `src/app/layout.tsx`: Hardcodes `<title>Eagle Pathway Business OS</title>`.
- `src/app/login/page.tsx` & `src/app/register/page.tsx`: Hardcode `"EP"` emblem, `"Eagle Pathway Business OS"` heading, and `founder@eaglepathway.et` placeholders.
- `src/app/(app)/settings/settings-client.tsx`: Hardcodes `user@eaglepathway.et` member invite placeholder.
- `src/app/(app)/tutors/page.tsx`: Legacy route left solely to redirect `/tutors` -> `/team`.

### B. Domain Vocabulary & Role Coupling
- `prisma/schema.prisma` (`TransactionClassification.TUTOR_OR_CONTRACTOR_PAYOUT`): Embeds `"TUTOR_*"` directly inside a universal financial enum, propagated to `src/modules/inbox/parser.ts`, `src/modules/inbox/service.ts`, and `src/app/(app)/dashboard/command-inbox-client.tsx`.
- `src/modules/finance/service.ts` (`getSpendableCashWaterfall`) & `src/app/(app)/dashboard/page.tsx`: Hardcode `"Tutor, Contractor & Employee Payables"` / `"- Tutor/Staff Payables"` regardless of tenant industry.
- `src/modules/identity/permissions.ts`:
  - `FINANCE_MANAGER` description references `"tutor payouts"`.
  - `OPERATIONS_COORDINATOR` description still states `"Manages students, guardians, tutors, tutoring arrangements, schedules, and attendance."`
- `src/modules/inbox/parser.ts`: Embeds education keywords (`tutor`, `instructor`, `teaching payout`, `tuition`) in core transaction classification heuristics.

### C. Missing Universal Reality & Configurability Primitives
- No tenant extension registry (`TenantExtension`): Any tenant sees identical operational vocabulary and capabilities regardless of `IndustryType`.
- No configurable tenant policy store (`OrganizationPolicy`):
  - Duplicate-block confidence threshold (`0.80` in `src/modules/inbox/service.ts`) is hardcoded.
  - Duplicate detection lookback window (`48h` in `src/modules/quality/monitor.ts`) is hardcoded.
  - Default invoice accounting mode (`isAdvanceBilling: true` in `src/modules/finance/service.ts`) is hardcoded.
  - Minimum spendable cash buffer / reserve target is absent (hardcoded `0`).
  - Default COA (`src/modules/accounting/coa.ts`) omits standard trading/retail accounts (`1200 Inventory Asset`, `5015 Cost of Goods Sold`) unless added universally or via retail extension setup.
- No universal `CatalogItem` entity for products, goods, subscriptions, and services.

---

## 2. Core vs. Industry Extension Classification Matrix

| Capability / Entity | Layer | Rationale |
| :--- | :--- | :--- |
| `Organization`, `User`, `Role`, `Membership`, `Session`, `AuditEvent` | **Universal Core** | Identity, RBAC, multi-tenant boundary, audit trail |
| `TenantExtension`, `OrganizationPolicy` | **Universal Core** | Configurable module activation & business policy engine |
| `Customer`, `Payee`, `CatalogItem`, `Contract`, `DeliveryRecord` | **Universal Core** | Counterparties, catalog goods/services, commercial fulfillment |
| `Account`, `JournalEntry`, `JournalEntryLine`, `CashAccount` | **Universal Core** | Double-entry general ledger & cash/restricted funds |
| `CustomerInvoice`, `Payment`, `PaymentAllocation`, `PayeeAccrual`, `Expense`, `PayoutPolicy` | **Universal Core** | Invoices, AR/AP, revenue recognition, payouts, expenses |
| `InboxTransaction`, reconciliation candidates, `DataQualityReport` | **Universal Core** | Bank/SMS intake, explainable matching, continuous integrity checks |
| `RegulatorySource`, `RegulatoryDocument`, `TaxRule`, `TaxPeriod`, `RegulatoryAlert` | **Country Pack (Ethiopia Compliance)** | Versioned statutory tax rules & human-verified legal provenance |
| `CopilotSession`, `CopilotMessage`, `CopilotProposedAction`, `BusinessRealitySnapshot` | **Universal Core (AI Engine)** | Federated read-only intelligence & approval-gated tool execution |
| Student-Guardian links, tutoring schedules, attendance, teaching split presets | **Extension (`ext.education`)** | Education vertical (used by Eagle Pathway, invisible to retail/agency) |
| Stock ledger (`InventoryMovement`), SKU on-hand valuation, COGS sale posting | **Extension (`ext.retail_inventory`)** | Retail/Distribution vertical (isolated per tenant) |
| Projects, milestones, retainers, billable time framing | **Extension (`ext.professional_services`)** | Consulting/Agency vertical |

---

## 3. Target Architecture & Extension Isolation Model

1. **Tenant Extension Isolation**:
   - Extensions are activated per organization in `TenantExtension(organizationId, extensionKey, isEnabled, config)`.
   - Every extension service and API endpoint calls `assertExtensionEnabled(ctx, extensionKey)` *after* `assertPermission` and `organizationId` verification.
   - A tenant without `ext.retail_inventory` cannot create or read `InventoryMovement` records, receives zero retail nav clutter, and never has retail prompts/metrics injected into its Copilot context.
   - Every extension mutation still posts balanced `JournalEntry` rows strictly through Core `postJournalEntryInTx`, ensuring Trial Balance and Spendable Cash remain single-source-of-truth across all industries.

2. **Business Reality Engine (`src/modules/reality/engine.ts`)**:
   - `getBusinessRealitySnapshot(ctx)` aggregates:
     1. Core financial position (`getExecutiveMetrics`, `getSpendableCashWaterfall`, `runDataQualityMonitor`)
     2. Configurable `OrganizationPolicy` values & `terminology` labels
     3. Active `ExtensionRealitySlice[]` collected strictly from extensions enabled for `ctx.organizationId` via each registered extension's `realityProvider(ctx)`.
   - The AI Copilot consumes `getBusinessRealitySnapshot(ctx)` so its explanations, metrics, and citations cover both Core accounting reality and active industry reality (e.g., Retail SKU inventory asset value vs. Education delivery payouts).

---

## 4. Concrete Phased Migration Plan (Zero-Breaking Changes First)

- **Phase A (Non-Breaking Foundation — Implemented Now)**:
  - Add `TenantExtension`, `OrganizationPolicy`, `CatalogItem`, and `InventoryMovement` via additive Prisma migration.
  - Add `1200 INVENTORY_ASSET` and `5015 COST_OF_GOODS_SOLD` lazily/additively to Chart of Accounts.
  - Replace hardcoded branding (`"Eagle Pathway Business OS"`) and hardcoded role/UI vocabulary with neutral Business OS defaults + extension-driven terminology.
  - Externalize hardcoded policies (`duplicateConfidenceThreshold`, `duplicateWindowHours`, `defaultAdvanceBilling`, `minimumCashReserveEtb`) via `OrganizationPolicy`.
  - Prove the design with one full vertical slice: `ext.retail_inventory` operating cleanly alongside an `ext.education` Eagle Pathway tenant.
- **Phase B (Safe Enum Alias Cleanup — Planned Non-Destructive)**:
  - Add `PAYEE_OR_CONTRACTOR_PAYOUT` to `TransactionClassification` in Postgres, backfill rows / alias UI, and deprecate `TUTOR_OR_CONTRACTOR_PAYOUT` only after a two-release compatibility window (requires explicit enum migration SQL).
- **Phase C (Supplier First-Class Directory & Universal Evidence Attachments)**:
  - Extract `Supplier` directory from `Expense.vendorName`/`supplierTin` strings and add polymorphic `EvidenceDocument` attachments across `Expense`, `Payment`, `CustomerInvoice`, and `InventoryMovement`.
- **Phase D (Dedicated `ext.education` Module Migration)**:
  - If Eagle Pathway requires specialized student-guardian attendance records beyond core `Customer` / `Contract` / `DeliveryRecord`, implement them strictly inside `src/modules/extensions/education.ts` gated by `ext.education`, never in Core.
