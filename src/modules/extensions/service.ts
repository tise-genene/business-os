import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ForbiddenError, ValidationError } from "@/lib/errors";
import { recordAuditEvent, type DbClient } from "@/modules/identity/audit";
import {
  assertPermission,
  PERMISSIONS,
  type ActorContext,
} from "@/modules/identity/permissions";
import {
  defaultExtensionsForIndustry,
  EXTENSION_CATALOG,
  EXTENSION_KEYS,
  NEUTRAL_DEFAULT_TERMINOLOGY,
  POLICY_KEYS,
  POLICY_SCHEMAS,
  type ExtensionKey,
  type PolicyKey,
  type TenantTerminology,
} from "./registry";

export const setTenantExtensionSchema = z.object({
  extensionKey: z.enum(EXTENSION_KEYS),
  isEnabled: z.boolean(),
  config: z.record(z.string(), z.unknown()).optional(),
});

export const upsertOrganizationPolicySchema = z.object({
  policyKey: z.enum(POLICY_KEYS),
  value: z.unknown(),
  effectiveFrom: z.coerce.date().optional(),
});

export async function provisionDefaultExtensionsInTx(
  tx: DbClient,
  organizationId: string,
  industry: Parameters<typeof defaultExtensionsForIndustry>[0],
) {
  const keys = defaultExtensionsForIndustry(industry);
  for (const key of keys) {
    const def = EXTENSION_CATALOG[key];
    await tx.tenantExtension.upsert({
      where: {
        organizationId_extensionKey: {
          organizationId,
          extensionKey: key,
        },
      },
      update: {},
      create: {
        organizationId,
        extensionKey: key,
        isEnabled: true,
        config: def.defaultConfig as Prisma.InputJsonValue,
      },
    });
  }
}

export async function listTenantExtensions(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.ORG_READ);
  const rows = await prisma.tenantExtension.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: { extensionKey: "asc" },
  });
  const byKey = new Map(rows.map((r) => [r.extensionKey, r]));

  return EXTENSION_KEYS.map((key) => {
    const def = EXTENSION_CATALOG[key];
    const row = byKey.get(key);
    return {
      key: def.key,
      name: def.name,
      description: def.description,
      targetIndustries: def.targetIndustries,
      isEnabled: row?.isEnabled ?? false,
      config:
        row && typeof row.config === "object" && row.config !== null
          ? (row.config as Record<string, unknown>)
          : def.defaultConfig,
      installedAt: row?.installedAt?.toISOString() ?? null,
    };
  });
}

export async function setTenantExtension(
  ctx: ActorContext,
  rawInput: z.input<typeof setTenantExtensionSchema>,
) {
  assertPermission(ctx, PERMISSIONS.ORG_UPDATE);
  const parsed = setTenantExtensionSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid extension configuration", parsed.error.flatten());
  }

  const def = EXTENSION_CATALOG[parsed.data.extensionKey];
  const mergedConfig = {
    ...def.defaultConfig,
    ...(parsed.data.config ?? {}),
  };
  const configParsed = def.configSchema.safeParse(mergedConfig);
  if (!configParsed.success) {
    throw new ValidationError(
      `Invalid configuration for extension '${def.name}'`,
      configParsed.error.flatten(),
    );
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.tenantExtension.upsert({
      where: {
        organizationId_extensionKey: {
          organizationId: ctx.organizationId,
          extensionKey: parsed.data.extensionKey,
        },
      },
      update: {
        isEnabled: parsed.data.isEnabled,
        config: configParsed.data as Prisma.InputJsonValue,
      },
      create: {
        organizationId: ctx.organizationId,
        extensionKey: parsed.data.extensionKey,
        isEnabled: parsed.data.isEnabled,
        config: configParsed.data as Prisma.InputJsonValue,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: parsed.data.isEnabled
        ? "extension.enabled"
        : "extension.disabled",
      entityType: "TenantExtension",
      entityId: updated.id,
      metadata: {
        extensionKey: updated.extensionKey,
        isEnabled: updated.isEnabled,
      },
    });

    return updated;
  });
}

export async function isExtensionEnabled(
  organizationId: string,
  extensionKey: ExtensionKey,
): Promise<boolean> {
  const row = await prisma.tenantExtension.findUnique({
    where: {
      organizationId_extensionKey: {
        organizationId,
        extensionKey,
      },
    },
    select: { isEnabled: true },
  });
  return Boolean(row?.isEnabled);
}

/**
 * Enforces strict tenant isolation for industry extensions: no organization may
 * invoke or inspect another industry extension's routes/data without enabling it.
 */
export async function assertExtensionEnabled(
  ctx: Pick<ActorContext, "organizationId">,
  extensionKey: ExtensionKey,
): Promise<void> {
  const enabled = await isExtensionEnabled(ctx.organizationId, extensionKey);
  if (!enabled) {
    const def = EXTENSION_CATALOG[extensionKey];
    throw new ForbiddenError(
      `Extension '${def.name}' (${extensionKey}) is not enabled for this workspace.`,
      "Enable this module under Settings & Access -> Industry Extensions if your business uses it.",
    );
  }
}

export async function listOrganizationPolicies(ctx: ActorContext) {
  assertPermission(ctx, PERMISSIONS.ORG_READ);
  return prisma.organizationPolicy.findMany({
    where: { organizationId: ctx.organizationId },
    orderBy: [{ policyKey: "asc" }, { effectiveFrom: "desc" }],
  });
}

export async function getOrganizationPolicyValue<T>(
  organizationId: string,
  policyKey: PolicyKey,
  defaultValue: T,
  asOfDate = new Date(),
): Promise<T> {
  const row = await prisma.organizationPolicy.findFirst({
    where: {
      organizationId,
      policyKey,
      effectiveFrom: { lte: asOfDate },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOfDate } }],
    },
    orderBy: { effectiveFrom: "desc" },
  });
  if (!row) return defaultValue;
  return row.value as T;
}

export async function upsertOrganizationPolicy(
  ctx: ActorContext,
  rawInput: z.input<typeof upsertOrganizationPolicySchema>,
) {
  assertPermission(ctx, PERMISSIONS.ORG_UPDATE);
  const parsed = upsertOrganizationPolicySchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new ValidationError("Invalid policy payload", parsed.error.flatten());
  }

  const schema = POLICY_SCHEMAS[parsed.data.policyKey];
  const valueCheck = schema.safeParse(parsed.data.value);
  if (!valueCheck.success) {
    throw new ValidationError(
      `Invalid value for policy '${parsed.data.policyKey}'`,
      valueCheck.error.flatten(),
    );
  }

  const effectiveFrom =
    parsed.data.effectiveFrom ??
    new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");

  return prisma.$transaction(async (tx) => {
    const record = await tx.organizationPolicy.upsert({
      where: {
        organizationId_policyKey_effectiveFrom: {
          organizationId: ctx.organizationId,
          policyKey: parsed.data.policyKey,
          effectiveFrom,
        },
      },
      update: {
        value: valueCheck.data as Prisma.InputJsonValue,
        updatedByUserId: ctx.userId,
      },
      create: {
        organizationId: ctx.organizationId,
        policyKey: parsed.data.policyKey,
        value: valueCheck.data as Prisma.InputJsonValue,
        effectiveFrom,
        updatedByUserId: ctx.userId,
      },
    });

    await recordAuditEvent(tx, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "organization.policy_updated",
      entityType: "OrganizationPolicy",
      entityId: record.id,
      metadata: {
        policyKey: record.policyKey,
        effectiveFrom: effectiveFrom.toISOString().slice(0, 10),
      },
    });

    return record;
  });
}

export async function getTenantTerminology(
  organizationId: string,
): Promise<TenantTerminology> {
  const [enabledExtensions, customPolicy] = await Promise.all([
    prisma.tenantExtension.findMany({
      where: { organizationId, isEnabled: true },
      orderBy: { extensionKey: "asc" },
    }),
    getOrganizationPolicyValue<Partial<TenantTerminology>>(
      organizationId,
      "terminology.labels",
      {},
    ),
  ]);

  let resolved: TenantTerminology = { ...NEUTRAL_DEFAULT_TERMINOLOGY };
  for (const ext of enabledExtensions) {
    const def = EXTENSION_CATALOG[ext.extensionKey as ExtensionKey];
    if (def?.defaultTerminology) {
      resolved = { ...resolved, ...def.defaultTerminology };
    }
  }
  return { ...resolved, ...customPolicy };
}
