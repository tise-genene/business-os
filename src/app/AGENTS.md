# `src/app/AGENTS.md` — UI & API Boundary Rules

These rules are active whenever editing anything under `src/app/`.

1. **Zero Client-Side Monetary or Tax Math**: Never perform multiplication/division on ETB amounts or hardcode Ethiopian tax percentages/thresholds (e.g., `0.03`, `0.15`, `0.30`, `10000`, `20000`) inside React components. Call server APIs (`/api/tax` `evaluateWht` or `/api/finance`) backed by `Decimal.js` and PostgreSQL `TaxRule` records.
2. **Thin Components Only**: Do not import `@/lib/db` in client components (`"use client"`). Server pages read via `src/modules/**` after calling `requireServerActorContext()`; API routes authenticate with `requireApiActorContext()`, parse inputs via `zod`, and format failures with `handleRouteError`.
3. **Never Display Fabricated Metrics**: Always show explicit empty states when ledger balances or operational records do not exist. Show formulas and provenance links alongside computed cash/tax metrics.
