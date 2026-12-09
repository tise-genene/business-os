# Security & Financial Integrity Model

## 1. Threat Model & Core Principles

Financial records, student/guardian PII, tutor compensation, and legal compliance state are sensitive assets. The platform enforces defense-in-depth at authentication, authorization, tenant scoping, database constraints, and AI/regulatory boundaries.

## 2. Authentication & Session Management

- **Password Storage**: Passwords are hashed using Node's `crypto.scrypt` with unique per-user 16-byte random salts (`N=16384, r=8, p=1`) and verified using timing-safe comparison (`crypto.timingSafeEqual`).
- **Session Tokens**: Cryptographically random 32-byte tokens stored in `HTTP-only`, `SameSite=Lax`, `Secure` (in production) cookies. Only the SHA-256 hash of the token is persisted in `Session.tokenHash`.
- **Auth Abstraction**: All login/session operations sit behind `src/modules/identity/auth.ts`, allowing seamless transition to Supabase Auth or OIDC later without rewriting domain authorization.

## 3. Tenant Isolation

- **Zero Trust in Client Tenant IDs**: API routes and Server Actions derive `organizationId` from the authenticated `Session.activeOrganizationId` (or verify explicit `Membership` for the requested organization).
- **Scoped Data Access**: Every tenant-owned repository/service helper accepts `ActorContext { userId, organizationId, permissions }` and includes `organizationId` in `WHERE` clauses.
- **Cross-Tenant Denial**: Attempting to access or mutate a resource belonging to another organization returns `403 Forbidden` or `404 Not Found` and does not leak existence. Automated integration tests verify cross-tenant isolation.

## 4. Role-Based Access Control (RBAC)

- Permissions use fine-grained resource:action strings:
  - `org:read`, `org:update`, `org:manage_members`, `org:manage_roles`
  - `audit:read`
  - `operations:read`, `operations:write`
  - `finance:read`, `finance:write`, `finance:approve`
  - `accounting:read`, `accounting:post`
  - `regulatory:read`, `regulatory:manage_sources`, `regulatory:review`, `regulatory:approve`
  - `copilot:query`, `copilot:propose`, `copilot:approve`
- Default system roles created per organization: `OWNER`, `FINANCE_MANAGER`, `OPERATIONS_COORDINATOR`, `REGULATORY_REVIEWER`, `AUDITOR`.

## 5. Financial Integrity Controls

- **Database Transactions**: Multi-step financial state changes run inside `prisma.$transaction`.
- **Immutability**: Posted `JournalEntry` rows and `AuditEvent` rows have no update/delete endpoints or service methods.
- **Idempotency**: Duplicate payment protection via unique `(organizationId, idempotencyKey)` and transactional checks.
- **Server-Side Environment Validation**: `src/lib/env.ts` validates required environment variables at startup; no secrets are prefixed with `NEXT_PUBLIC_`.

## 6. Regulatory & AI Security Guardrails

- **Official Source Verification**: Unverified sources or Telegram channels cannot feed authoritative tax rules.
- **No Unapproved Rule Activation**: AI cannot approve `RegulatoryDocument` or `TaxRule` records; `regulatory:approve` is strictly enforced server-side.
- **Public-Only Ingestion**: Ingestion adapters only access public government websites and public Telegram web/API endpoints without bypassing authentication, CAPTCHAs, or access controls.
- **AI Copilot Guardrails**: AI tools run with the authenticated user's `ActorContext`, default to read-only, and require human confirmation before any state-changing action.
