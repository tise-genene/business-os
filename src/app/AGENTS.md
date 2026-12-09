# `src/app/AGENTS.md` — UI & API Boundary Rules

These rules are active whenever editing anything under `src/app/`.

1. **Zero Client-Side Monetary or Tax Math**: Never perform multiplication/division on ETB amounts or hardcode Ethiopian tax percentages/thresholds (e.g., `0.03`, `0.15`, `0.30`, `10000`, `20000`) inside React components. Call server APIs (`/api/tax` `evaluateWht` or `/api/finance`) backed by `Decimal.js` and PostgreSQL `TaxRule` records.
2. **Thin Components Only & Unified Client Error Pipeline**: Do not import `@/lib/db` or runtime `@/modules/**` in client components (`"use client"`) or `src/components/`. Use `apiRequest` (`@/lib/api-client`) and `<ErrorBanner />` (`@/components/error-banner`) so all network/server errors display user-friendly messages and `requestId` traces.
3. **API Route Contracts & Observability**: Wrap API route handlers with `withApiObservability` (`@/lib/http`) and validate request bodies via `parseApiContract` using schemas from `@/lib/api-contracts` (never cast `payload as never`).
4. **Never Display Fabricated Metrics**: Always show explicit empty states when ledger balances or operational records do not exist. Show formulas and provenance links alongside computed cash/tax metrics.
