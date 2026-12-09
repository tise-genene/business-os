# Eagle Pathway Business OS

Internal financial, operational, and regulatory intelligence operating system for **Eagle Pathway Education Services PLC** (Addis Ababa, Ethiopia), architected with tenant isolation to support future multi-company SaaS evolution.

## Architectural Principles

- **Modular Monolith**: Next.js (App Router) + strict TypeScript + server-side domain services + Prisma + PostgreSQL.
- **Financial Integrity First**: Double-entry accounting foundation, `Decimal(19, 4)` ETB precision, immutable posted journal entries, server-side calculations, and append-only audit trails.
- **Clear Financial Distinctions**: Cash collected is never conflated with revenue earned, student prepayments, tutor compensation liabilities, or company commission income.
- **Version-Aware Ethiopian Tax & Regulatory Intelligence**: Source-grounded pipeline with provenance tracking, content hashing, human verification gates, and effective-dated legal rules. Never invents tax rules or auto-activates unverified laws.
- **AI Copilot Governance**: Provider-independent tool-calling layer with read-only defaults, deterministic calculation tools, source citations, and mandatory human approval for mutations.

## Visual Identity

- Primary Blue: `#1E4D9B`
- Gold Accent: `#C9A84C`

## Documentation Index

- [AGENTS.md](AGENTS.md) — Engineering standards, domain invariants, and agent guardrails
- [Product Specification](docs/PRODUCT_SPEC.md) — Business context, workflows, modules, and open questions
- [Architecture](docs/ARCHITECTURE.md) — Modular monolith design, module boundaries, and regulatory pipeline
- [Data Model](docs/DATA_MODEL.md) — Domain entities, relationships, lifecycles, and constraints
- [Security](docs/SECURITY.md) — Auth, RBAC, tenant isolation, auditability, and AI/regulatory guardrails
- [Roadmap](docs/ROADMAP.md) — Phased implementation plan and milestone acceptance criteria
- [Architecture Decisions](docs/ARCHITECTURE_DECISIONS.md) — Recorded ADRs and rationale

## Local Development Setup

> **Database Safety**: Never connect to or modify any production database. Local development uses an isolated PostgreSQL 16 database instance.

### Prerequisites

- Node.js 22+
- PostgreSQL 16 (either an isolated local cluster or an isolated dev database)

### Quick Start

1. Copy `.env.example` to `.env` (and `.env.test` for automated integration tests).
2. Ensure the isolated PostgreSQL 16 cluster is running (on this machine, an isolated cluster was initialized in `.local/pgdata` on port `55432` with `eagle_pathway_dev` and `eagle_pathway_test`):
   ```powershell
   pg_ctl -D .local/pgdata -l .local/postgres.log -o "-p 55432" start
   ```
   (Stop it when finished with `pg_ctl -D .local/pgdata stop`.)
3. Install dependencies:
   ```bash
   npm install
   ```
4. Run database migrations:
   ```bash
   npx prisma migrate deploy
   ```
5. (Optional) Seed initial development roles and verified regulatory source registry entries:
   ```bash
   npm run db:seed
   ```
6. Start the development server:
   ```bash
   npm run dev
   ```
7. Run verification checks:
   ```bash
   npm run typecheck
   npm run lint
   npm test
   ```
