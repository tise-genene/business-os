# Implementation Roadmap

## Phase 0: Discovery & Architecture (Complete)
- Workspace inspection, domain modeling, security model, ADR documentation, and verification of official Ethiopian regulatory institutions.

## Phase 1: Production Foundation (Complete)
- Next.js App Router + strict TypeScript + Tailwind CSS (`#1E4D9B` / `#C9A84C`).
- Isolated PostgreSQL 16 + Prisma schema & migrations.
- Authentication, Organization creation, Membership & Role assignment, RBAC, tenant isolation tests, and append-only `AuditEvent` infrastructure.

## Phase 2: Eagle Pathway Operations & Commercial Finance (Complete)
- Guardians, Students, Tutors, Tutoring Arrangements, Scheduled Lessons, and Attendance Verification.
- Customer Invoices, idempotent ETB Payments (`Cash != Revenue`), effective-dated `CommissionPolicy` splits, Tutor Compensation accruals & payouts, and Operating Expenses.

## Phase 3: Double-Entry Accounting Foundation (Complete)
- Seeded Ethiopian Education Services Chart of Accounts (`1010`–`5090`).
- Balanced `JournalEntry` posting (`DECIMAL(19, 4)`, `Decimal.js`), immutable posted entries with traceable reversals, Trial Balance, Profit & Loss, and Balance Sheet.

## Phase 4: Ethiopian Tax Intelligence & Live Regulatory Pipeline (Core Implemented)
- Standalone & UI-triggered live ingestion across verified `.gov.et` sources (`justice.gov.et`, `mofed.gov.et`, `aacarb.gov.et`, `orb.gov.et`, `ecc.gov.et`) + public Telegram HTML parser (`t.me/s/<handle>`).
- PDF download to private storage + Amharic/English text extraction (`unpdf`), `LegalProvision` splitting, SHA-256 deduplication, human verification & approval gates, and effective-dated `TaxRule` evaluation.
- Future Phase 4 enhancements: scanned-PDF OCR (Tesseract/Vision), `pgvector` semantic indexing, and `NODE_EXTRA_CA_CERTS` bundle for `mor.gov.et`.

## Phase 5 & 6: AI Business Copilot & Financial Intelligence (Core Implemented)
- Permission-controlled tool registry (`get_executive_summary`, `list_outstanding_receivables`, `list_tutor_payables`, `search_approved_tax_law`, `evaluate_hiring_affordability`, `propose_payment_recording`).
- Human-in-the-loop `CopilotProposedAction` approval before executing mutations.
- Future enhancements: external LLM provider streaming keys, automated scheduled cron workers (Redis/BullMQ when scale requires), and Telegram/email alert dispatch.
