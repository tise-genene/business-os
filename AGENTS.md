# AGENTS.md — Engineering Rules & Domain Invariants

This repository powers **Eagle Pathway Business OS** for Eagle Pathway Education Services PLC. Every contributor and AI coding agent must uphold these rules.

## 1. Non-Negotiable Financial & Accounting Invariants

1. **Cash != Revenue**: Never treat student cash collections as immediate company revenue. Distinguish cash received, unearned/advance tuition, earned tuition revenue, tutor compensation liabilities, and company commission income.
2. **Double-Entry Integrity**: Every posted `JournalEntry` must have `sum(debits) === sum(credits)` and at least two lines.
3. **Immutability of Posted Ledger Records**: Posted journal entries and audit events must never be silently edited or deleted. Corrections require explicit reversing or adjusting entries referencing the original entry.
4. **Monetary Precision**: Store ETB amounts as `DECIMAL(19, 4)` in PostgreSQL and handle arithmetic with integer minor units or `Decimal.js` on the server. Never use IEEE-754 `number` floats for financial calculations or perform monetary math in frontend components.
5. **Effective-Dated Policies**: Commission policies, tutor rates, and tax rules must be effective-dated and evaluated as of the transaction/service date—never hardcode percentages.
6. **Idempotency & Concurrency**: Payment recording, invoice posting, and ledger posting must use database transactions and idempotency keys/constraints to prevent duplicate financial records.

## 2. Tenant Isolation & Security Rules

1. **Mandatory Tenant Scoping**: Every tenant-owned database query and mutation must explicitly scope by `organizationId` derived from the authenticated user's verified session and active `Membership`. Never trust a client-supplied `organizationId` without verifying membership and role permissions.
2. **Server-Side Authorization**: Enforce RBAC permissions in server actions, route handlers, and domain services before executing business logic.
3. **No Privileged Browser Access**: Never expose database URLs, session secrets, service-role keys, or privileged credentials to client components.
4. **Database Isolation**: Never connect to or modify a production database. Use isolated local dev/test databases only.
5. **Audit Trail**: Every authentication event, organization/membership/role change, financial mutation, and regulatory approval/rejection must emit an immutable `AuditEvent`.

## 3. Ethiopian Regulatory Intelligence & AI Guardrails

1. **Never Invent Law**: Never fabricate Ethiopian tax rates, thresholds, filing deadlines, legal citations, or official URLs.
2. **Source Verification**: Do not mark a website or Telegram channel as `VERIFIED` without confirming its official government identity.
3. **Human Approval Gate**: AI may extract, summarize, and classify, but only authorized human reviewers can approve a legal document or activate a `TaxRule`.
4. **Provenance & Version Preservation**: Preserve original raw announcements/documents and extracted text separately with SHA-256 hashes. Never overwrite historical versions.
5. **AI Tool Discipline**: The AI copilot uses read-only tools by default, deterministic backend calculation services, and requires explicit human approval before creating or mutating financial or regulatory records.
6. **No Fabricated Demo Data**: Never present fake/mock financial metrics as real company data. Always show clear empty states when no records exist.

## 4. Code & Testing Standards

- **Strict TypeScript**: `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes` where practical. Validate all external inputs with `zod`.
- **Modular Boundaries**: Keep UI (`src/app`, `src/components`) thin; place business rules in `src/modules/<domain>/`.
- **Tests Are Mandatory**: Auth, RBAC, tenant isolation, audit logging, financial calculations, journal balancing, idempotency, tax effective-dating, and AI permission gates must have automated tests. Never skip failing tests.
- **Automated Verification Harness**: Before concluding any code change, run `npm run verify` (`scripts/verify-invariants.mjs`, `tsc --noEmit`, `next lint`) and run `vitest` strictly against `eagle_pathway_test` (never `eagle_pathway_dev`). Check `.agents/skills/` for domain runbooks (`verify-pipeline`, `prisma-windows-workflow`, `ethiopian-tax-rule-authoring`).
- **Documentation Sync**: Update `docs/` whenever architecture, schema, or phase status changes.
