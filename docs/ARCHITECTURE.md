# System Architecture — Eagle Pathway Business OS

## 1. Architectural Style: Modular Monolith

Eagle Pathway Business OS is built as a **modular monolith** using Next.js (App Router), strict TypeScript, server-side application services, Prisma ORM, and PostgreSQL.

Why modular monolith:
- Strong ACID transactions across operational, financial, and double-entry ledger updates without distributed transaction complexity.
- Single deployment unit and type-safe boundaries between UI, API/actions, and domain services.
- Clean internal module interfaces (`src/modules/*`) allow extracting background workers (e.g., for regulatory ingestion/OCR) when operational volume requires it.

## 2. Technology Stack

| Layer | Choice | Status | Rationale |
| :--- | :--- | :--- | :--- |
| **Framework** | Next.js (App Router) + React | Phase 1 | Unified server rendering, Server Actions, Route Handlers, and UI shell |
| **Language** | TypeScript (`strict: true`) | Phase 1 | Compile-time safety across domain models and validation schemas |
| **Styling** | Tailwind CSS + design tokens | Phase 1 | Rapid, consistent UI with Eagle Pathway `#1E4D9B` & `#C9A84C` palette |
| **Database** | PostgreSQL 16 | Phase 1 | Relational integrity, ACID transactions, FTS, future `pgvector` support |
| **ORM** | Prisma | Phase 1 | Typed schema, declarative migrations, transactional client (`$transaction`) |
| **Validation** | Zod | Phase 1 | Runtime validation at API, form, env, and AI tool boundaries |
| **Auth** | Session-based Auth Service (Argon2id/scrypt + HTTP-only cookie) behind `AuthProvider` interface | Phase 1 | Works locally offline with zero external lock-in; cleanly swappable for Supabase Auth |
| **Testing** | Vitest | Phase 1 | Fast unit + PostgreSQL integration tests for invariants and isolation |
| **Background Jobs** | Node worker / scheduled CLI scripts initially; BullMQ + Redis only when needed | Phase 1 / 4 | Avoids premature Redis infrastructure while keeping ingestion decoupled |
| **Object Storage** | Local private storage adapter (`./storage/private`) behind `ObjectStorage` interface -> S3/Supabase Storage | Phase 1 / 4 | Preserves raw regulatory PDFs and receipts securely outside public web root |
| **AI Copilot** | Provider-independent tool-calling adapter | Phase 5 | Supports Anthropic/OpenAI/Gemini with deterministic backend tools |

---

## 3. Domain Module Boundaries

```
src/
├── app/                     # Next.js App Router pages & HTTP route handlers (thin layer)
├── components/              # Reusable UI components & App Shell
├── lib/                     # Infrastructure: env, db, logger, crypto, calendar, errors
└── modules/
    ├── identity/            # Auth, Users, Sessions, Organizations, Memberships, Roles, RBAC, Audit
    ├── operations/          # Phase 2: Students, Guardians, Tutors, Arrangements, Lessons, Attendance
    ├── finance/             # Phase 2: Invoices, Payments, Compensation, Commissions, Expenses
    ├── accounting/          # Phase 3: COA, Journal Entries, General Ledger, Trial Balance, Statements
    ├── regulatory/          # Phase 1+4: Source Registry, Telegram/Web Ingestion, OCR, Versioned KB, Review
    └── copilot/             # Phase 5: Tool registry, read-only queries, approval-gated proposals
```

### Dependency Rules

1. `app/` and `components/` may call server services in `modules/*/service.ts` via Server Actions or Route Handlers, but **never** execute raw Prisma queries or financial math directly.
2. `accounting` owns the General Ledger and Journal posting API. `finance` posts accounting entries **through** `accounting` service transactions, never mutating `JournalEntryLine` directly.
3. `identity` provides `requireAuthContext()` and `assertPermission()` consumed by every module.
4. `regulatory` operates on global/shared verified Ethiopian legal knowledge plus organization-specific tax obligations/alerts. Only `APPROVED` rules are exposed to tax calculation engines and the AI copilot as authoritative.
5. `copilot` invokes registered domain services as typed tools with permission checks; write tools always create a `ProposedAction` requiring human approval.

---

## 4. Ethiopian Regulatory Intelligence Pipeline Architecture

```
[1. Source Registry] (MOR, MOJ, MOF, AARB, ORB, ECC, Verified Telegram)
        │
        ▼
[2. Ingestion Adapters] (Telegram Public Channel Adapter / Web Scraper / PDF Fetcher)
        │  (Captures raw text, Amharic/English, timestamp, URL, attachments, SHA-256)
        ▼
[3. Raw Storage + IngestedItem] (Private object storage + PostgreSQL metadata)
        │
        ▼
[4. Extraction & OCR] (PDF text extraction, scanned OCR, table/article parsing)
        │
        ▼
[5. Classification & Deduplication] (Proclamation/Regulation/Directive/Draft/Notice)
        │
        ▼
[6. Source Verification & Human Legal Review Workspace]
        │  (AI summarizes & proposes; Human Reviewer verifies & approves/rejects)
        ▼
[7. Versioned Legal Knowledge Base] (Effective dates, amendments, supersessions)
        │
        ├──► [8. Hybrid Retrieval (PostgreSQL FTS + pgvector)] ──► [AI Copilot (Cited)]
        └──► [9. Tax Rules Engine & Regulatory Alerts]
```

### Key Pipeline Guarantees

- **Independent Execution**: Ingestion monitors run as standalone worker/CLI jobs independent of the Next.js request lifecycle.
- **Deduplication**: Content SHA-256 hash + `(sourceId, externalMessageId)` unique constraints prevent duplicate ingestion and track edits cleanly.
- **Immutability**: Raw fetched bytes and original announcement text are never overwritten when an updated version or amendment arrives.
- **Strict Separation of Authority**: A Telegram announcement or draft regulation never becomes an active `TaxRule` automatically. It enters `PENDING_REVIEW` and requires explicit approval by a user with `regulatory:approve` permission.

---

## 5. Implementation Status Matrix

| Component | Phase 1 (Current Milestone) | Planned Future Phases |
| :--- | :--- | :--- |
| **Auth, Organizations, RBAC, Tenant Isolation, Audit** | Implemented & tested | SSO / Supabase Auth adapter, email invites |
| **App Shell & Navigation** | Implemented (all 10+ areas scaffolded with honest empty states) | Full domain CRUD workflows per phase |
| **Regulatory Source Registry & Review Foundation** | Schema, verified/unverified source registry, initial review workspace | Live scheduled Telegram/web workers, OCR, pgvector |
| **Education Operations & Finance** | Modeled in architecture; UI empty states | Phase 2 full implementation |
| **Double-Entry Accounting Engine** | Modeled in architecture; UI empty states | Phase 3 full implementation |
| **Tax Calculation & AI Copilot** | Modeled in architecture; UI empty states | Phase 4–5 full implementation |
