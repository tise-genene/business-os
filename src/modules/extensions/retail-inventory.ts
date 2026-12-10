import {
  AccountType,
  CatalogItemType,
  InventoryMovementType,
  NormalBalance,
} from "@prisma/client";
import Decimal from "decimal.js";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { divMoney, formatEtb, mulMoney, roundEtb, toDecimal, toPrismaDecimal } from "@/lib/money";
import { postJournalEntryInTx } from "@/modules/accounting/journal";
import { recordAuditEvent, type DbClient } from "@/modules/identity/audit";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";
import type { ExtensionRealitySlice } from "./registry";
import { assertExtensionEnabled } from "./service";

export const recordInventoryMovementSchema = z.object({
  catalogItemId: z.string().min(1),
  movementType: z.nativeEnum(InventoryMovementType),
  quantity: z.union([z.string(), z.number()]),
  unitCostEtb: z.union([z.string(), z.number()]).optional(),
  cashAccountId: z.string().optional().nullable(),
  referenceNumber: z.string().trim().max(120).optional().nullable(),
  occurredAt: z.coerce.date().optional(),
  notes: z.string().trim().max(400).optional().nullable(),
});

async function ensureRetailAccount(
  tx: DbClient,
  organizationId: string,
  systemRole: "INVENTORY_ASSET" | "COST_OF_GOODS_SOLD" | "ACCRUED_PAYABLE" | "BANK_DEFAULT",
) {
  const existing = await tx.account.findFirst({
    where: { organizationId, systemRole, isActive: true },
  });
  if (existing) return existing;

  const defaults = {
    INVENTORY_ASSET: {
      code: "1200",
      name: "Inventory Asset (ETB)",
      type: AccountType.ASSET,
      normalBalance: NormalBalance.DEBIT,
    },
    COST_OF_GOODS_SOLD: {
      code: "5015",
      name: "Cost of Goods Sold",
      type: AccountType.EXPENSE,
      normalBalance: NormalBalance.DEBIT,
    },
    ACCRUED_PAYABLE: {
      code: "2020",
      name: "Accrued Payables & Commissions",
      type: AccountType.LIABILITY,
      normalBalance: NormalBalance.CREDIT,
    },
    BANK_DEFAULT: {
      code: "1020",
      name: "Commercial Bank Account (ETB)",
      type: AccountType.ASSET,
      normalBalance: NormalBalance.DEBIT,
    },
  }[systemRole];

  return tx.account.create({
    data: {
      organizationId,
      code: defaults.code,
      name: defaults.name,
      type: defaults.type,
      normalBalance: defaults.normalBalance,
      systemRole,
      isSystem: true,
    },
  });
}

export async function listInventoryStockSummary(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.OPERATIONS_READ);
  await assertExtensionEnabled(ctx, "ext.retail_inventory");

  const [items, movements] = await Promise.all([
    prisma.catalogItem.findMany({
      where: {
        organizationId: ctx.organizationId,
        itemType: CatalogItemType.GOODS,
        isActive: true,
      },
      orderBy: { name: "asc" },
    }),
    prisma.inventoryMovement.findMany({
      where: { organizationId: ctx.organizationId },
      orderBy: { occurredAt: "desc" },
    }),
  ]);

  const statsByItem = new Map<
    string,
    { qty: Decimal; valueEtb: Decimal; lastMovedAt: Date | null }
  >();

  for (const m of movements) {
    const cur = statsByItem.get(m.catalogItemId) ?? {
      qty: new Decimal(0),
      valueEtb: new Decimal(0),
      lastMovedAt: null,
    };
    const qDelta = toDecimal(m.quantityDelta);
    const valDelta = qDelta.isNegative()
      ? toDecimal(m.totalCostEtb).neg()
      : toDecimal(m.totalCostEtb);
    cur.qty = cur.qty.plus(qDelta);
    cur.valueEtb = cur.valueEtb.plus(valDelta);
    if (!cur.lastMovedAt || m.occurredAt > cur.lastMovedAt) {
      cur.lastMovedAt = m.occurredAt;
    }
    statsByItem.set(m.catalogItemId, cur);
  }

  return items.map((item) => {
    const st = statsByItem.get(item.id);
    const onHandQty = st ? st.qty : new Decimal(0);
    const totalCostEtb = st ? Decimal.max(0, st.valueEtb) : new Decimal(0);
    const avgCost = onHandQty.gt(0)
      ? roundEtb(divMoney(totalCostEtb, onHandQty))
      : new Decimal(0);

    return {
      catalogItemId: item.id,
      sku: item.sku,
      name: item.name,
      unitLabel: item.unitLabel,
      sellingPriceEtb: toDecimal(item.unitPriceEtb).toFixed(2),
      onHandQty: onHandQty.toFixed(2),
      avgUnitCostEtb: avgCost.toFixed(2),
      inventoryValueEtb: totalCostEtb.toFixed(2),
      lastMovedAt: st?.lastMovedAt?.toISOString() ?? null,
    };
  });
}

export async function recordInventoryMovement(
  ctx: ActorContext,
  rawInput: z.input<typeof recordInventoryMovementSchema>,
) {
  assertPermission(ctx, PERMISSIONS.FINANCE_WRITE);
  await assertExtensionEnabled(ctx, "ext.retail_inventory");

  const parsed = recordInventoryMovementSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid inventory movement details", parsed.error.flatten());
  }

  const absQty = toDecimal(parsed.data.quantity);
  if (absQty.lte(0)) {
    throw new ValidationError("Movement quantity must be greater than zero");
  }

  return prisma.$transaction(async (tx) => {
    const item = await tx.catalogItem.findFirst({
      where: {
        id: parsed.data.catalogItemId,
        organizationId: ctx.organizationId,
      },
    });
    if (!item) {
      throw new NotFoundError("Catalog item not found in organization");
    }
    if (item.itemType !== CatalogItemType.GOODS) {
      throw new ValidationError(
        `Inventory movements apply only to physical GOODS items ('${item.name}' is ${item.itemType}).`,
      );
    }

    const existingMoves = await tx.inventoryMovement.findMany({
      where: {
        organizationId: ctx.organizationId,
        catalogItemId: item.id,
      },
    });
    let currentQty = new Decimal(0);
    let currentVal = new Decimal(0);
    for (const m of existingMoves) {
      const q = toDecimal(m.quantityDelta);
      currentQty = currentQty.plus(q);
      currentVal = currentVal.plus(
        q.isNegative() ? toDecimal(m.totalCostEtb).neg() : toDecimal(m.totalCostEtb),
      );
    }

    let quantityDelta = absQty;
    let unitCost =
      parsed.data.unitCostEtb !== undefined
        ? toDecimal(parsed.data.unitCostEtb)
        : new Decimal(0);

    if (parsed.data.movementType === InventoryMovementType.SALE_ISSUE) {
      if (absQty.gt(currentQty)) {
        throw new ValidationError(
          `Insufficient stock for ${item.sku} (${item.name}): requested ${absQty.toFixed(2)}, on hand ${currentQty.toFixed(2)}.`,
        );
      }
      quantityDelta = absQty.neg();
      if (unitCost.lte(0)) {
        unitCost = currentQty.gt(0)
          ? roundEtb(divMoney(Decimal.max(0, currentVal), currentQty))
          : new Decimal(0);
      }
    } else if (parsed.data.movementType === InventoryMovementType.PURCHASE_RECEIPT) {
      if (unitCost.lte(0)) {
        throw new ValidationError("Purchase receipt requires a positive unit cost (ETB).");
      }
    }

    const totalCostEtb = roundEtb(mulMoney(absQty, unitCost));
    const occurredAt = parsed.data.occurredAt ?? new Date();

    const inventoryAcc = await ensureRetailAccount(tx, ctx.organizationId, "INVENTORY_ASSET");
    let journalEntryId: string | null = null;

    if (totalCostEtb.gt(0)) {
      if (parsed.data.movementType === InventoryMovementType.PURCHASE_RECEIPT) {
        let creditAccId: string;
        if (parsed.data.cashAccountId) {
          const cashAcc = await tx.cashAccount.findFirst({
            where: {
              id: parsed.data.cashAccountId,
              organizationId: ctx.organizationId,
            },
          });
          if (!cashAcc) throw new NotFoundError("Cash account not found in organization");
          creditAccId =
            cashAcc.glAccountId ??
            (await ensureRetailAccount(tx, ctx.organizationId, "BANK_DEFAULT")).id;
        } else {
          creditAccId = (
            await ensureRetailAccount(tx, ctx.organizationId, "ACCRUED_PAYABLE")
          ).id;
        }

        const je = await postJournalEntryInTx(tx, ctx, {
          entryDate: occurredAt,
          description: `Inventory receipt: ${absQty.toFixed(2)} ${item.unitLabel} ${item.name}`,
          sourceType: "EXT_RETAIL_PURCHASE",
          sourceId: item.id,
          lines: [
            {
              accountId: inventoryAcc.id,
              debitEtb: totalCostEtb.toFixed(4),
              creditEtb: "0",
              description: `Stock in — ${item.sku}`,
            },
            {
              accountId: creditAccId,
              debitEtb: "0",
              creditEtb: totalCostEtb.toFixed(4),
              description: parsed.data.cashAccountId
                ? `Paid inventory purchase (${item.sku})`
                : `Payable for inventory receipt (${item.sku})`,
            },
          ],
        });
        journalEntryId = je.id;
      } else if (parsed.data.movementType === InventoryMovementType.SALE_ISSUE) {
        const cogsAcc = await ensureRetailAccount(
          tx,
          ctx.organizationId,
          "COST_OF_GOODS_SOLD",
        );
        const je = await postJournalEntryInTx(tx, ctx, {
          entryDate: occurredAt,
          description: `Inventory COGS issue: ${absQty.toFixed(2)} ${item.unitLabel} ${item.name}`,
          sourceType: "EXT_RETAIL_SALE_ISSUE",
          sourceId: item.id,
          lines: [
            {
              accountId: item.costAccountId ?? cogsAcc.id,
              debitEtb: totalCostEtb.toFixed(4),
              creditEtb: "0",
              description: `COGS — ${item.sku} ${item.name}`,
            },
            {
              accountId: inventoryAcc.id,
              debitEtb: "0",
              creditEtb: totalCostEtb.toFixed(4),
              description: `Reduce Inventory Asset — ${item.sku}`,
            },
          ],
        });
        journalEntryId = je.id;
      }
    }

    const movement = await tx.inventoryMovement.create({
      data: {
        organizationId: ctx.organizationId,
        catalogItemId: item.id,
        movementType: parsed.data.movementType,
        quantityDelta: toPrismaDecimal(quantityDelta),
        unitCostEtb: toPrismaDecimal(unitCost),
        totalCostEtb: toPrismaDecimal(totalCostEtb),
        referenceNumber: parsed.data.referenceNumber ?? null,
        occurredAt,
        journalEntryId,
        notes: parsed.data.notes ?? null,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "extension.retail.inventory_moved",
      entityType: "InventoryMovement",
      entityId: movement.id,
      metadata: {
        sku: item.sku,
        movementType: movement.movementType,
        quantityDelta: quantityDelta.toFixed(2),
        totalCostEtb: totalCostEtb.toFixed(2),
        journalEntryId,
      },
    });

    return { movement, journalEntryId };
  });
}

export async function getRetailInventoryRealitySlice(
  ctx: ActorContext,
): Promise<ExtensionRealitySlice> {
  const stock = await listInventoryStockSummary(ctx);
  const totalValueEtb = stock.reduce(
    (sum, s) => sum.plus(toDecimal(s.inventoryValueEtb)),
    new Decimal(0),
  );
  const totalUnits = stock.reduce(
    (sum, s) => sum.plus(toDecimal(s.onHandQty)),
    new Decimal(0),
  );
  const lowStockItems = stock.filter((s) => toDecimal(s.onHandQty).lte(2));

  const highlights: string[] = [
    `Retail catalog tracks ${stock.length} active GOODS SKU(s) totaling ${totalUnits.toFixed(2)} units (Inventory Asset Value: ${formatEtb(totalValueEtb)}).`,
  ];
  if (lowStockItems.length > 0) {
    highlights.push(
      `Low/zero stock alert on: ${lowStockItems
        .slice(0, 5)
        .map((i) => `${i.sku} (${i.onHandQty})`)
        .join(", ")}.`,
    );
  }

  return {
    extensionKey: "ext.retail_inventory",
    label: "Retail & Inventory Extension",
    summaryMetrics: {
      activeGoodsSkus: stock.length,
      totalUnitsOnHand: totalUnits.toFixed(2),
      inventoryAssetValueEtb: totalValueEtb.toFixed(2),
      lowStockSkuCount: lowStockItems.length,
    },
    highlights,
    citations: [
      {
        label: "Inventory Stock Ledger (ext.retail_inventory)",
        reference: `Org ${ctx.organizationSlug} · ${stock.length} SKU(s)`,
      },
    ],
  };
}
