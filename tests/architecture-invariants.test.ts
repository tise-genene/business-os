import { describe, expect, it } from "vitest";
import { runInvariantChecks } from "../scripts/verify-invariants.mjs";

describe("Architectural & Financial Invariant Fitness Checks", () => {
  it("enforces thin UI, immutable ledger/audit records, zero hardcoded tax thresholds, and mandatory tenant scoping", () => {
    const result = runInvariantChecks(process.cwd());
    expect(result.violations).toEqual([]);
    expect(result.ok).toBe(true);
  });
});
