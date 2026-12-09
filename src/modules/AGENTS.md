# `src/modules/AGENTS.md` — Domain Module & Ledger Invariants

These rules are active whenever editing anything under `src/modules/`.

1. **Mandatory Tenant Scoping & RBAC**: Every tenant-owned query or mutation must start with `assertPermission(ctx, PERMISSIONS.*)` and explicitly filter by `organizationId: ctx.organizationId`.
2. **Atomic Transactions & Audit Events**: Any mutation affecting money, tax rules, memberships, or regulatory approvals must run inside `prisma.$transaction` and call `recordAuditEvent(tx, ...)` with entity provenance.
3. **Ledger Immutability**: Never update or delete `JournalEntryLine` or `AuditEvent`. `JournalEntry.update` is permitted ONLY inside `reverseJournalEntry` to mark `status = REVERSED` alongside a balanced reversing entry.
4. **Versioned Tax & Money Precision**: Perform all ETB arithmetic with `@/lib/money` (`Decimal.js`, 4-decimal DB storage). Never hardcode tax rates/thresholds; query `evaluateWhtEligibility` (`src/modules/tax/wht-engine.ts`) or `calculateVerifiedTax` (`src/modules/tax/service.ts`) using effective dates.
5. **Reconcile Before Posting**: Preserve raw imported bank/SMS artifacts and attach explainable confidence scores (`findReconciliationCandidates`) so duplicates link cleanly (`RECONCILED`) without double posting.
