# `src/modules/AGENTS.md` — Domain Module & Ledger Invariants

These rules are active whenever editing anything under `src/modules/`.

1. **Mandatory Tenant Scoping & RBAC**: Every tenant-owned query or mutation must start with `assertPermission(ctx, PERMISSIONS.*)` and explicitly filter by `organizationId: ctx.organizationId`.
2. **Atomic Transactions & Audit Events**: Any mutation affecting money, tax rules, memberships, or regulatory approvals must run inside `prisma.$transaction` and call `recordAuditEvent(tx, ...)` with entity provenance.
3. **Ledger Immutability & Write Authority**: Never update or delete `JournalEntryLine` or `AuditEvent`. `JournalEntry.update` is permitted ONLY inside `reverseJournalEntry`, and financial table `.create()` calls belong strictly inside their authorized domain service (`accounting/journal.ts`, `finance/service.ts`, `operations/service.ts`).
4. **Versioned Tax, AI Evals & Data Quality**: Perform all ETB arithmetic with `@/lib/money` (`Decimal.js`). Query `TaxRule` via `wht-engine.ts` / `tax/service.ts`. Changes to Copilot tools/guidance must pass `runCopilotEvaluationSuite` (`src/modules/copilot/evals.ts`) without regression; financial anomalies are monitored via `runDataQualityMonitor` (`src/modules/quality/monitor.ts`).
5. **Extension Isolation & Business Reality**: Industry-specific logic must live under `src/modules/extensions/`, validate per-tenant config with Zod, call `assertExtensionEnabled(ctx, key)` on every route/service entry, and publish read-only `ExtensionRealitySlice` data into `src/modules/reality/engine.ts` (`getBusinessRealitySnapshot`).
6. **Reconcile & Structured Logs**: Preserve raw imported bank/SMS artifacts (`findReconciliationCandidates`) to prevent double posting, and use `@/lib/logger` (with automatic secret redaction and correlation IDs) instead of raw `console.*`.
