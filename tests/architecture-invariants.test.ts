import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { runInvariantChecks } from "../scripts/verify-invariants.mjs";

describe("Architectural & Financial Invariant Fitness Checks", () => {
  it("enforces thin UI, module boundaries, authorized financial writes, and mandatory tenant scoping on live codebase", () => {
    const result = runInvariantChecks(process.cwd());
    expect(result.violations).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it("detects client math, upward imports, unauthorized ledger writes, and missing tenant scoping in isolated negative fixtures", () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "eagle-fitness-"));
    try {
      fs.mkdirSync(path.join(tmpRoot, "src", "app", "bad"), { recursive: true });
      fs.mkdirSync(path.join(tmpRoot, "src", "modules", "finance"), { recursive: true });
      fs.mkdirSync(path.join(tmpRoot, "src", "modules", "inbox"), { recursive: true });

      fs.writeFileSync(
        path.join(tmpRoot, "tsconfig.json"),
        JSON.stringify({
          compilerOptions: { strict: true, noUncheckedIndexedAccess: true },
        }),
      );

      // 1. Client component doing tax math & importing DB
      fs.writeFileSync(
        path.join(tmpRoot, "src", "app", "bad", "client.tsx"),
        `"use client";\nimport { prisma } from "@/lib/db";\nconst wht = Number(amount) * 0.03;\n`,
      );

      // 2. Unauthorized direct journalEntry.create outside accounting/journal.ts + upward import
      fs.writeFileSync(
        path.join(tmpRoot, "src", "modules", "finance", "bypass.ts"),
        `import { something } from "@/app/dashboard/page";\nawait prisma.journalEntry.create({ data: {} });\n`,
      );

      // 3. Missing organizationId on multi-tenant query
      fs.writeFileSync(
        path.join(tmpRoot, "src", "modules", "inbox", "unscoped.ts"),
        `await prisma.expense.findMany({ where: { status: "PAID" } });\n`,
      );

      const res = runInvariantChecks(tmpRoot);
      expect(res.ok).toBe(false);
      expect(res.violations.some((v) => v.includes("import '@/lib/db'"))).toBe(true);
      expect(res.violations.some((v) => v.includes("client-side tax/monetary"))).toBe(true);
      expect(res.violations.some((v) => v.includes("must not depend upward"))).toBe(true);
      expect(res.violations.some((v) => v.includes("Direct JournalEntry/Line creation"))).toBe(
        true,
      );
      expect(res.violations.some((v) => v.includes("lacks explicit 'organizationId'"))).toBe(
        true,
      );
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
