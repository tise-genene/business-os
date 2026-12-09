# Implementation Roadmap

## Phase 0: Discovery & Architecture (Complete)
- Workspace inspection, domain modeling, security model, ADR documentation, and initial verification of official Ethiopian regulatory institutions.

## Phase 1: Production Foundation & Initial Regulatory Registry (Current Milestone)
- Next.js App Router + strict TypeScript + Tailwind CSS (`#1E4D9B` / `#C9A84C`).
- Isolated PostgreSQL 16 + Prisma schema & migrations.
- Authentication (register/login/logout/session), Organization creation, Membership & Role assignment, RBAC permission enforcement.
- Tenant isolation enforcement and automated tests.
- Append-only `AuditEvent` infrastructure.
- Clean application shell with navigation for all core business areas + empty states.
- Initial Ethiopian Regulatory Source Registry (`mor.gov.et`, `justice.gov.et`, `mofed.gov.et`, `aacarb.gov.et`, `orb.gov.et`, `ecc.gov.et`, and flagged Telegram channels requiring explicit verification) plus initial review workspace & document provenance schema.

## Phase 2: Eagle Pathway Operations & Commercial Finance
- Students, Guardians, Tutors, Tutoring Arrangements, Lesson Schedules, Attendance & Completed Lessons.
- Customer Invoices, Payment recording with duplicate protection, Unearned Revenue vs. Earned Revenue tracking.
- Effective-dated `CommissionPolicy`, Tutor Compensation accruals, Payout batches, Operating Expenses.

## Phase 3: Double-Entry Accounting Foundation
- Ethiopian-friendly Chart of Accounts template.
- Automated & manual double-entry Journal Posting (`sum(debits) == sum(credits)`).
- Reversing/adjusting entries (no silent edits/deletions).
- General Ledger, Trial Balance, P&L, Balance Sheet, Cash Flow report.
- Ethiopian Calendar + Gregorian dual date presentation.

## Phase 4: Ethiopian Tax Intelligence & Full Regulatory Pipeline
- Standalone Telegram public channel & web monitor workers (`mor.gov.et`, `justice.gov.et`).
- PDF text extraction + Amharic/English OCR + SHA-256 deduplication + private object storage.
- Version-aware `LegalProvision` & `TaxRule` knowledge base with PostgreSQL FTS + `pgvector`.
- Tax Period tracking (VAT, WHT, TOT, Income Tax, PAYE) & prioritized Regulatory Alerts.

## Phase 5: AI Business Copilot
- Provider-independent LLM integration with typed tool calling.
- Read-only financial/operational/regulatory retrieval tools by default.
- Cited tax responses distinguishing enacted law from administrative notices.
- Human-in-the-loop `ProposedAction` approval workflow for financial postings.

## Phase 6: Intelligence & Automation
- Cash flow forecasting and hiring affordability simulations.
- Automated receipt/document extraction, anomaly alerts, and Telegram/email notification delivery.
