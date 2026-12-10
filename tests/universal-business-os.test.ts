import {
  CatalogItemType,
  IndustryType,
  InventoryMovementType,
  WhtSupplyType,
} from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";
import { ForbiddenError, ValidationError } from "@/lib/errors";
import { getFinancialStatements } from "@/modules/accounting/reports";
import { postJournalEntry } from "@/modules/accounting/journal";
import { prisma } from "@/lib/db";
import { createCatalogItem } from "@/modules/catalog/service";
import { askCopilot } from "@/modules/copilot/service";
import {
  listInventoryStockSummary,
  recordInventoryMovement,
} from "@/modules/extensions/retail-inventory";
import {
  getTenantTerminology,
  listTenantExtensions,
  upsertOrganizationPolicy,
} from "@/modules/extensions/service";
import { listCashAccounts } from "@/modules/finance/service";
import { registerUser, resolveSession } from "@/modules/identity/auth";
import { createOrganization } from "@/modules/identity/organization";
import { getBusinessRealitySnapshot } from "@/modules/reality/engine";
import { resetTestDatabase } from "./helpers";

describe("Universal Business OS: Multi-Industry Extensions, Policies & Business Reality Engine", () => {
  beforeEach(async () => {
    await resetTestDatabase();
  });

  it("supports Eagle Pathway (ext.education) alongside an unrelated Retail tenant (ext.retail_inventory) with strict extension isolation", async () => {
    // 1. Register Tenant A: Eagle Pathway (Education Services)
    const userA = await registerUser({
      email: "edu-founder@eaglepathway.et",
      password: "Password123!",
      fullName: "Education Founder",
    });
    await createOrganization(
      userA.user.id,
      {
        name: "Eagle Pathway Education Services",
        slug: "eagle-pathway-edu",
        industry: IndustryType.EDUCATION_SERVICES,
      },
      { sessionId: userA.sessionId },
    );
    const ctxA = (await resolveSession(userA.sessionToken))!.actorContext!;

    // 2. Register Tenant B: Completely unrelated Retail company
    const userB = await registerUser({
      email: "owner@abyssiniaretail.et",
      password: "Password123!",
      fullName: "Retail Owner",
    });
    await createOrganization(
      userB.user.id,
      {
        name: "Abyssinia Electronics Retail PLC",
        slug: "abyssinia-retail",
        industry: IndustryType.TRADING_RETAIL,
      },
      { sessionId: userB.sessionId },
    );
    const ctxB = (await resolveSession(userB.sessionToken))!.actorContext!;

    // Check provisioned extensions & isolated terminology
    const extsA = await listTenantExtensions(ctxA);
    expect(extsA.find((e) => e.key === "ext.education")?.isEnabled).toBe(true);
    expect(extsA.find((e) => e.key === "ext.retail_inventory")?.isEnabled).toBe(false);

    const extsB = await listTenantExtensions(ctxB);
    expect(extsB.find((e) => e.key === "ext.retail_inventory")?.isEnabled).toBe(true);
    expect(extsB.find((e) => e.key === "ext.education")?.isEnabled).toBe(false);

    const termA = await getTenantTerminology(ctxA.organizationId);
    const termB = await getTenantTerminology(ctxB.organizationId);
    expect(termA.payeesLabel).toBe("Tutors & Instructors");
    expect(termB.customersLabel).toBe("Buyers & Accounts");
    expect(termB.accruedPayablesLabel).toBe("Staff & Commission Payables");

    // Tenant A MUST be blocked from accessing retail extension APIs/services
    await expect(listInventoryStockSummary(ctxA)).rejects.toBeInstanceOf(ForbiddenError);

    // Fund Tenant B's bank account with initial equity ETB 400,000
    const accountsB = await prisma.account.findMany({
      where: { organizationId: ctxB.organizationId },
    });
    const bankAccB = accountsB.find((a) => a.systemRole === "BANK_DEFAULT")!;
    const equityAccB = accountsB.find((a) => a.systemRole === "EQUITY_CAPITAL")!;
    await postJournalEntry(ctxB, {
      entryDate: new Date("2026-12-01"),
      description: "Owner capital funding for retail store",
      lines: [
        { accountId: bankAccB.id, debitEtb: "400000", creditEtb: "0" },
        { accountId: equityAccB.id, debitEtb: "0", creditEtb: "400000" },
      ],
    });
    const cashB = (await listCashAccounts(ctxB))[0]!;

    // Tenant B creates a physical GOODS SKU and records purchase receipt + sale issue
    const laptopItem = await createCatalogItem(ctxB, {
      sku: "lpt-001",
      name: "Business Laptop 14-inch",
      itemType: CatalogItemType.GOODS,
      defaultSupplyType: WhtSupplyType.GOODS,
      unitLabel: "Unit",
      unitPriceEtb: "38000",
    });

    await recordInventoryMovement(ctxB, {
      catalogItemId: laptopItem.id,
      movementType: InventoryMovementType.PURCHASE_RECEIPT,
      quantity: "10",
      unitCostEtb: "25000",
      cashAccountId: cashB.id,
      referenceNumber: "PO-2026-01",
      occurredAt: new Date("2026-12-02"),
    });

    // Guard: Cannot sell/issue more stock than available on hand
    await expect(
      recordInventoryMovement(ctxB, {
        catalogItemId: laptopItem.id,
        movementType: InventoryMovementType.SALE_ISSUE,
        quantity: "15",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    // Issue 3 units cleanly -> COGS 75,000, remaining Inventory Asset = 175,000
    await recordInventoryMovement(ctxB, {
      catalogItemId: laptopItem.id,
      movementType: InventoryMovementType.SALE_ISSUE,
      quantity: "3",
      referenceNumber: "SO-2026-01",
      occurredAt: new Date("2026-12-03"),
    });

    const stockB = await listInventoryStockSummary(ctxB);
    expect(stockB).toHaveLength(1);
    expect(stockB[0]?.onHandQty).toBe("7.00");
    expect(stockB[0]?.inventoryValueEtb).toBe("175000.00");

    // Core General Ledger for Tenant B remains 100% balanced (Bank 150,000 + Inv 175,000 + COGS 75,000 = Equity 400,000)
    const fsB = await getFinancialStatements(ctxB);
    expect(fsB.trialBalance.isBalanced).toBe(true);
    expect(fsB.balanceSheet.isBalanced).toBe(true);

    // Configure Tenant B minimum cash reserve buffer policy = ETB 50,000
    await upsertOrganizationPolicy(ctxB, {
      policyKey: "finance.minimum_cash_reserve_etb",
      value: "50000.00",
    });

    // Federated Business Reality Engine inspects BOTH Core finance AND Tenant B's Retail extension
    const realityB = await getBusinessRealitySnapshot(ctxB);
    expect(realityB.enabledExtensions).toEqual(["ext.retail_inventory"]);
    expect(realityB.coreFinance.trueSpendableCashEtb).toBe("150000.00");
    expect(realityB.coreFinance.spendableCashAboveReserveEtb).toBe("100000.00");
    expect(realityB.extensionSlices).toHaveLength(1);
    expect(realityB.extensionSlices[0]?.summaryMetrics.inventoryAssetValueEtb).toBe(
      "175000.00",
    );

    // Tenant A's Business Reality Engine sees ONLY Education extension, ZERO retail data
    const realityA = await getBusinessRealitySnapshot(ctxA);
    expect(realityA.enabledExtensions).toEqual(["ext.education"]);
    expect(realityA.extensionSlices[0]?.extensionKey).toBe("ext.education");

    // Copilot reasons across Core Spendable Cash + Retail Extension Inventory seamlessly
    const copilotB = await askCopilot(ctxB, {
      prompt: "What is our inventory value and spendable cash above reserve?",
    });
    expect(copilotB.message.content).toContain("ETB 175,000.00");
    expect(copilotB.message.content).toContain("ETB 100,000.00");

    const copilotA = await askCopilot(ctxA, {
      prompt: "What is our business reality summary?",
    });
    expect(copilotA.message.content).toContain("Education & Tutoring Operations");
    expect(copilotA.message.content).not.toContain("175,000.00");
  });
});
