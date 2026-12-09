# Architecture Decision Records (ADRs)

## ADR-001: Modular Monolith with Next.js App Router
- **Status**: Accepted
- **Context**: Eagle Pathway needs rapid, reliable delivery of tightly coupled operational, accounting, and compliance workflows by a small founding engineering team.
- **Decision**: Build a modular monolith in Next.js (App Router) + TypeScript with strict module boundaries under `src/modules/`.
- **Consequences**: Strong ACID transactions across modules and low operational overhead. Future worker processes (e.g., regulatory monitors) can import the same TypeScript domain services without splitting databases prematurely.

## ADR-002: PostgreSQL 16 + Prisma ORM + `DECIMAL(19, 4)`
- **Status**: Accepted
- **Context**: Accounting and regulatory provenance require strict relational constraints, ACID transactions, and exact decimal arithmetic.
- **Decision**: Use PostgreSQL 16 with Prisma ORM. Represent all ETB monetary values as `Decimal(19, 4)` in PostgreSQL and perform calculations using exact decimal/integer math on the server.
- **Consequences**: Zero floating-point rounding drift; clean migrations; future support for PostgreSQL full-text search and `pgvector`.

## ADR-003: Isolated Authentication Adapter (Swappable with Supabase Auth)
- **Status**: Accepted
- **Context**: Production deployment may use Supabase Auth, while local development and offline CI/sandbox testing must work reliably with zero external network or credential dependencies.
- **Decision**: Implement a clean `AuthService` interface backed by scrypt password hashing + HTTP-only hashed session tokens stored in PostgreSQL (`Session`), structured so a Supabase Auth adapter can replace token issuance without changing RBAC or tenant isolation.
- **Consequences**: Fully self-contained auth testing in Phase 1; zero vendor lock-in.

## ADR-004: Multi-Tenant Organization Scoping via Verified Membership
- **Status**: Accepted
- **Context**: Eagle Pathway Education Services PLC is the sole initial tenant, but the platform is designed to evolve into a multi-company SaaS.
- **Decision**: Attach `organizationId` to all company-scoped tables. Resolve `ActorContext` on every server call from the authenticated `Session` + `Membership` + `Role`.
- **Consequences**: Cross-tenant isolation is enforced uniformly at the service layer and verified by automated tests.

## ADR-005: Immutable Double-Entry Ledger & Append-Only Audit Log
- **Status**: Accepted
- **Context**: Financial integrity requires full traceability and zero silent tampering.
- **Decision**: `JournalEntry` rows once `POSTED` and all `AuditEvent` rows are immutable. Corrections are modeled via explicit reversing entries.
- **Consequences**: Reliable auditability and GAAP/IFRS-aligned reporting.

## ADR-006: Canonical UTC Dates + Ethiopian Calendar Presentation Layer
- **Status**: Accepted
- **Context**: Ethiopian businesses operate with both the Ethiopian Calendar (Ge'ez/EC, fiscal year Hamle 1 – Sene 30) and the Gregorian Calendar.
- **Decision**: Store all timestamps in UTC and canonical calendar dates in ISO/PostgreSQL `DATE`. Implement deterministic EC <-> Gregorian conversion utilities in `src/lib/calendar/ethiopian.ts` for display and fiscal period grouping.
- **Consequences**: Unambiguous chronological ordering and sorting while presenting native Ethiopian dates to users.

## ADR-007: Source Verification & Human Approval Gate for Regulatory Intelligence
- **Status**: Accepted
- **Context**: Government Telegram channels and third-party forwards can be spoofed, and announcements/drafts are not immediately enforceable law.
- **Decision**: Maintain explicit `verificationStatus` on `RegulatorySource` and `reviewStatus` on `IngestedAnnouncement`, `RegulatoryDocument`, and `TaxRule`. Require `regulatory:approve` permission by a human reviewer before any rule becomes authoritative.
- **Consequences**: Prevents AI hallucinations or unverified social posts from corrupting tax compliance logic.
