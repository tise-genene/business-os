---
name: verify-pipeline
description: >-
  Use this skill before completing any code edit or reporting test/build results in Eagle Pathway Business OS. Enforces Windows PowerShell syntax, isolated test database execution (eagle_pathway_test), architectural invariant checks, typecheck, lint, Vitest, and production build.
---

# Verification & Anti-Slop Pipeline

Never claim checks pass without running all relevant gates against the current state of the files.

## Steps

1. **Check PostgreSQL availability** (isolated local cluster on port `55432`, never touch system port `5432`):
   ```powershell
   pg_isready -h localhost -p 55432
   ```
2. **Run architectural invariant, TypeScript, and ESLint checks** (uses Windows `npm` chain):
   ```powershell
   npm run verify
   ```
3. **Run the full Vitest suite (architecture fitness, API contracts, AI evals, data quality, and accounting/tax tests) against `eagle_pathway_test` ONLY** (PowerShell 5.1 uses `;` not `&&`; `resetTestDatabase` refuses `eagle_pathway_dev`):
   ```powershell
   $env:DATABASE_URL="postgresql://eagle@localhost:55432/eagle_pathway_test?schema=public"; npx vitest run
   ```
4. **Run the production build** when UI, routing, or Prisma changes occurred:
   ```powershell
   npm run build
   ```
   *(On Windows sandbox transient `EPERM: mkdir`, retry; if persistent, run `npm run build` with `BypassSandbox: true`.)*
5. **Report exact observed results**: State exact counts (files passed, tests passed/failed), migration status, and never extrapolate unprinted output.
