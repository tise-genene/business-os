import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const TENANT_MODELS = new Set([
  "customer",
  "payee",
  "payoutPolicy",
  "contract",
  "deliveryRecord",
  "cashAccount",
  "customerInvoice",
  "payment",
  "paymentAllocation",
  "payeeAccrual",
  "expense",
  "inboxTransaction",
  "account",
  "journalEntry",
  "journalEntryLine",
  "taxPeriod",
  "copilotSession",
  "copilotProposedAction",
  "membership",
  "role",
  "tenantExtension",
  "organizationPolicy",
  "catalogItem",
  "inventoryMovement",
]);

function walkFiles(dir, extensions) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next" || entry.name === ".local") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, extensions));
    } else if (extensions.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

function rel(rootDir, filePath) {
  return path.relative(rootDir, filePath).replaceAll("\\", "/");
}

function hasRuntimeImport(content, modulePattern) {
  const importRegex = /^import\s+(?!type\s)[^;]*from\s+["']([^"']+)["']/gm;
  let match;
  while ((match = importRegex.exec(content)) !== null) {
    if (modulePattern.test(match[1] ?? "")) {
      return match[1];
    }
  }
  return null;
}

export function runInvariantChecks(rootDir = process.cwd()) {
  const violations = [];

  // 1. Strict TypeScript flags must remain intact
  const tsconfigPath = path.join(rootDir, "tsconfig.json");
  if (!fs.existsSync(tsconfigPath)) {
    violations.push("tsconfig.json is missing.");
  } else {
    const tsconfig = JSON.parse(fs.readFileSync(tsconfigPath, "utf8"));
    const opts = tsconfig.compilerOptions ?? {};
    if (opts.strict !== true) {
      violations.push("tsconfig.json: compilerOptions.strict must be true.");
    }
    if (opts.noUncheckedIndexedAccess !== true) {
      violations.push(
        "tsconfig.json: compilerOptions.noUncheckedIndexedAccess must be true.",
      );
    }
  }

  // 2. Test DB safety guard must exist in tests/helpers.ts
  const testHelperPath = path.join(rootDir, "tests", "helpers.ts");
  if (fs.existsSync(testHelperPath)) {
    const helperContent = fs.readFileSync(testHelperPath, "utf8");
    if (!helperContent.includes("eagle_pathway_test")) {
      violations.push(
        "tests/helpers.ts: resetTestDatabase must strictly guard against truncating non-test databases (eagle_pathway_test).",
      );
    }
  }

  // 3. UI & Component Boundary Checks (src/app, src/components)
  const appAndComponentFiles = [
    ...walkFiles(path.join(rootDir, "src", "app"), [".ts", ".tsx"]),
    ...walkFiles(path.join(rootDir, "src", "components"), [".ts", ".tsx"]),
  ];

  for (const file of appAndComponentFiles) {
    const r = rel(rootDir, file);
    const content = fs.readFileSync(file, "utf8");
    const lines = content.split(/\r?\n/);
    const isApiRoute = r.startsWith("src/app/api/");
    const isClient =
      lines[0]?.includes('"use client"') || lines[0]?.includes("'use client'");

    if (isClient || r.startsWith("src/components/")) {
      const badDb = hasRuntimeImport(content, /^@\/lib\/db/);
      if (badDb) {
        violations.push(`${r}: Client/component file must never import '@/lib/db'.`);
      }
      const badModule = hasRuntimeImport(content, /^@\/modules\//);
      if (badModule) {
        violations.push(
          `${r}: Client/component file must not import domain module '${badModule}' directly at runtime.`,
        );
      }
      const badNode = hasRuntimeImport(content, /^node:/);
      if (badNode) {
        violations.push(
          `${r}: Client/component file must not import Node builtin '${badNode}'.`,
        );
      }
    }

    if (!isApiRoute) {
      lines.forEach((line, idx) => {
        const ln = idx + 1;
        if (
          /\*\s*(0\.03|0\.02|0\.15|0\.30?|3|15|30)\s*(\/\s*100)?\b/.test(line) &&
          /(wht|vat|tax|amount|etb|gross|net|total|rate|commission)/i.test(line)
        ) {
          violations.push(
            `${r}:${ln}: Detected client-side tax/monetary calculation (${line.trim()}). Delegate math to server Decimal services.`,
          );
        }
        if (
          /(gross|amount|wht|vat|net|price|balance).*(parseFloat|Number\().*(\*|\/)/i.test(
            line,
          )
        ) {
          violations.push(
            `${r}:${ln}: Detected floating-point monetary math in UI (${line.trim()}).`,
          );
        }
      });
    }
  }

  // 4. Module Layer Dependency Boundaries
  const libFiles = walkFiles(path.join(rootDir, "src", "lib"), [".ts", ".tsx"]);
  for (const file of libFiles) {
    const r = rel(rootDir, file);
    const content = fs.readFileSync(file, "utf8");
    const badApp = hasRuntimeImport(content, /^@\/app\//);
    if (badApp) {
      violations.push(`${r}: Foundation helper must not import from '${badApp}'.`);
    }
    if (r !== "src/lib/api-contracts.ts") {
      const badModule = hasRuntimeImport(content, /^@\/modules\//);
      if (badModule) {
        violations.push(
          `${r}: Shared lib helper must not import from domain module '${badModule}' (except src/lib/api-contracts.ts).`,
        );
      }
    }
  }

  const moduleFiles = walkFiles(path.join(rootDir, "src", "modules"), [".ts"]);
  for (const file of moduleFiles) {
    const r = rel(rootDir, file);
    const content = fs.readFileSync(file, "utf8");
    const badAppOrComp = hasRuntimeImport(content, /^@\/(app|components)\//);
    if (badAppOrComp) {
      violations.push(
        `${r}: Domain module must not depend upward on UI/routes ('${badAppOrComp}').`,
      );
    }
  }

  // 5. Financial Write Authority, Ledger Immutability, SQL Safety, Hardcoded Tax Constants
  const srcFiles = walkFiles(path.join(rootDir, "src"), [".ts", ".tsx"]);
  const allowedReverseFile = "src/modules/accounting/journal.ts";
  const allowedFinanceService = "src/modules/finance/service.ts";
  const allowedOpsService = "src/modules/operations/service.ts";
  const allowedCatalogService = "src/modules/catalog/service.ts";
  const allowedRetailExtService = "src/modules/extensions/retail-inventory.ts";

  for (const file of srcFiles) {
    const r = rel(rootDir, file);
    const content = fs.readFileSync(file, "utf8");
    const lines = content.split(/\r?\n/);

    lines.forEach((line, idx) => {
      const ln = idx + 1;

      if (
        /\.(journalEntryLine|auditEvent)\.(update|updateMany|delete|deleteMany)\(/.test(
          line,
        )
      ) {
        violations.push(
          `${r}:${ln}: Immutable table violation (JournalEntryLine / AuditEvent must never be updated or deleted).`,
        );
      }
      if (/\.journalEntry\.(delete|deleteMany)\(/.test(line)) {
        violations.push(
          `${r}:${ln}: Immutable table violation (JournalEntry must never be deleted).`,
        );
      }
      if (/\.journalEntry\.(update|updateMany)\(/.test(line) && r !== allowedReverseFile) {
        violations.push(
          `${r}:${ln}: JournalEntry updates are forbidden outside reversal workflow in ${allowedReverseFile}.`,
        );
      }

      // Direct financial table write guards (must go through authorized accounting/finance/operations services)
      if (/\.journalEntry(?:Line)?\.create\(/.test(line) && r !== allowedReverseFile) {
        violations.push(
          `${r}:${ln}: Direct JournalEntry/Line creation forbidden outside ${allowedReverseFile}.`,
        );
      }
      if (
        /\.(payment|paymentAllocation|customerInvoice|expense)\.create\(/.test(line) &&
        r !== allowedFinanceService
      ) {
        violations.push(
          `${r}:${ln}: Direct financial record creation forbidden outside ${allowedFinanceService}.`,
        );
      }
      if (/\.payeeAccrual\.create\(/.test(line) && r !== allowedOpsService) {
        violations.push(
          `${r}:${ln}: Direct PayeeAccrual creation forbidden outside ${allowedOpsService}.`,
        );
      }
      if (/\.catalogItem\.create\(/.test(line) && r !== allowedCatalogService) {
        violations.push(
          `${r}:${ln}: Direct CatalogItem creation forbidden outside ${allowedCatalogService}.`,
        );
      }
      if (/\.inventoryMovement\.create\(/.test(line) && r !== allowedRetailExtService) {
        violations.push(
          `${r}:${ln}: Direct InventoryMovement creation forbidden outside ${allowedRetailExtService}.`,
        );
      }

      if (/\$(executeRawUnsafe|queryRawUnsafe)\b/.test(line)) {
        violations.push(
          `${r}:${ln}: Unsafe raw SQL method detected in src/. Use parameterized Prisma queries.`,
        );
      }

      if (
        r.startsWith("src/modules/") &&
        !r.endsWith("wht-engine.ts") &&
        /new\s+Decimal\(\s*["'](10000|20000)["']\s*\)/.test(line)
      ) {
        violations.push(
          `${r}:${ln}: Hardcoded Ethiopian WHT threshold in domain module. Query TaxRule via wht-engine.ts.`,
        );
      }
    });
  }

  // 6. Mandatory Tenant Scoping Check across domain modules
  const exemptTenantFiles = new Set([
    "src/modules/identity/auth.ts",
    "src/modules/identity/organization.ts",
    "src/modules/tax/wht-engine.ts",
    "src/modules/tax/service.ts",
    "src/modules/regulatory/registry.ts",
    "src/modules/regulatory/fetcher.ts",
  ]);

  const queryRegex =
    /(?:prisma|tx)\.([a-zA-Z]+)\.(findMany|findFirst|updateMany|deleteMany|aggregate|count)\(/g;

  for (const file of moduleFiles) {
    const r = rel(rootDir, file);
    if (exemptTenantFiles.has(r)) continue;

    const content = fs.readFileSync(file, "utf8");
    const lines = content.split(/\r?\n/);

    lines.forEach((line, idx) => {
      queryRegex.lastIndex = 0;
      let m;
      while ((m = queryRegex.exec(line)) !== null) {
        const model = m[1];
        if (!model || !TENANT_MODELS.has(model)) continue;

        const windowSlice = lines.slice(idx, idx + 16).join("\n");
        if (
          !/organizationId/.test(windowSlice) &&
          !/\/\/\s*@tenant-scope-exempt/.test(windowSlice)
        ) {
          violations.push(
            `${r}:${idx + 1}: Multi-tenant query on '${model}.${m[2]}' lacks explicit 'organizationId' scope within query block.`,
          );
        }
      }
    });
  }

  return {
    ok: violations.length === 0,
    violations,
  };
}

const isCli =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isCli) {
  const result = runInvariantChecks(process.cwd());
  if (!result.ok) {
    console.error("Invariant verification failed:\n");
    for (const v of result.violations) {
      console.error(` - ${v}`);
    }
    process.exit(1);
  }
  console.log("All architectural & financial invariants verified cleanly.");
}
