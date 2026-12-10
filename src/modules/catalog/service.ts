import { CatalogItemType, WhtSupplyType } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ConflictError, ValidationError } from "@/lib/errors";
import { toDecimal, toPrismaDecimal } from "@/lib/money";
import { recordAuditEvent } from "@/modules/identity/audit";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";

export const createCatalogItemSchema = z.object({
  sku: z.string().trim().min(2).max(60),
  name: z.string().trim().min(2).max(160),
  itemType: z.nativeEnum(CatalogItemType).default(CatalogItemType.SERVICE),
  defaultSupplyType: z.nativeEnum(WhtSupplyType).default(WhtSupplyType.SERVICES),
  unitLabel: z.string().trim().min(1).max(40).default("Unit"),
  unitPriceEtb: z.union([z.string(), z.number()]),
  revenueAccountId: z.string().optional().nullable(),
  costAccountId: z.string().optional().nullable(),
});

export async function listCatalogItems(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.OPERATIONS_READ);
  return prisma.catalogItem.findMany({
    where: { organizationId: ctx.organizationId, isActive: true },
    orderBy: [{ itemType: "asc" }, { name: "asc" }],
  });
}

export async function createCatalogItem(
  ctx: ActorContext,
  rawInput: z.input<typeof createCatalogItemSchema>,
) {
  assertPermission(ctx, PERMISSIONS.OPERATIONS_WRITE);
  const parsed = createCatalogItemSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid catalog item details", parsed.error.flatten());
  }

  const unitPrice = toDecimal(parsed.data.unitPriceEtb);
  if (unitPrice.isNegative()) {
    throw new ValidationError("Unit price cannot be negative");
  }

  const normalizedSku = parsed.data.sku.toUpperCase();

  return prisma.$transaction(async (tx) => {
    const existing = await tx.catalogItem.findUnique({
      where: {
        organizationId_sku: {
          organizationId: ctx.organizationId,
          sku: normalizedSku,
        },
      },
    });
    if (existing) {
      throw new ConflictError(`Catalog SKU '${normalizedSku}' already exists in workspace.`);
    }

    const item = await tx.catalogItem.create({
      data: {
        organizationId: ctx.organizationId,
        sku: normalizedSku,
        name: parsed.data.name,
        itemType: parsed.data.itemType,
        defaultSupplyType: parsed.data.defaultSupplyType,
        unitLabel: parsed.data.unitLabel,
        unitPriceEtb: toPrismaDecimal(unitPrice),
        revenueAccountId: parsed.data.revenueAccountId ?? null,
        costAccountId: parsed.data.costAccountId ?? null,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "catalog.item_created",
      entityType: "CatalogItem",
      entityId: item.id,
      metadata: {
        sku: item.sku,
        name: item.name,
        itemType: item.itemType,
      },
    });

    return item;
  });
}
