import type { Prisma, PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/db";
import { assertPermission, PERMISSIONS, type ActorContext } from "./permissions";

export type DbClient = PrismaClient | Prisma.TransactionClient;

export interface RecordAuditInput {
  organizationId?: string | null;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

export async function recordAuditEvent(
  db: DbClient,
  input: RecordAuditInput,
) {
  return db.auditEvent.create({
    data: {
      organizationId: input.organizationId ?? null,
      actorUserId: input.actorUserId ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
      ipAddress: input.ipAddress ?? null,
    },
  });
}

export async function listAuditEvents(
  ctx: ActorContext,
  options?: { limit?: number; actionPrefix?: string },
) {
  assertPermission(ctx, PERMISSIONS.AUDIT_READ);

  const limit = Math.min(Math.max(options?.limit ?? 50, 1), 200);

  return prisma.auditEvent.findMany({
    where: {
      organizationId: ctx.organizationId,
      ...(options?.actionPrefix
        ? { action: { startsWith: options.actionPrefix } }
        : {}),
    },
    include: {
      actor: {
        select: { id: true, email: true, fullName: true },
      },
    },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
}
