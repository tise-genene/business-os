import { RegulatorySourceType } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { handleRouteError } from "@/lib/http";
import { recordAuditEvent } from "@/modules/identity/audit";
import { assertPermission, PERMISSIONS } from "@/modules/identity/permissions";
import { requireApiActorContext } from "@/modules/identity/request-context";
import { runAllVerifiedMonitors } from "@/modules/regulatory/cli";
import { fetchAndIngestPublicTelegramChannel } from "@/modules/regulatory/telegram-adapter";
import { fetchAndIngestWebSource } from "@/modules/regulatory/web-adapter";

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    assertPermission(ctx, PERMISSIONS.REGULATORY_REVIEW);

    const body = (await request.json().catch(() => ({}))) as { sourceId?: string };

    if (body.sourceId) {
      const source = await prisma.regulatorySource.findUnique({
        where: { id: body.sourceId },
      });
      if (!source) throw new NotFoundError("Regulatory source not found");

      const result =
        source.sourceType === RegulatorySourceType.TELEGRAM_CHANNEL
          ? await fetchAndIngestPublicTelegramChannel(source.id)
          : await fetchAndIngestWebSource(source.id);

      await recordAuditEvent(prisma, {
        organizationId: ctx.organizationId,
        actorUserId: ctx.userId,
        action: "regulatory.live_fetch_triggered",
        entityType: "RegulatorySource",
        entityId: source.id,
        metadata: result as unknown as Record<string, unknown>,
      });

      return NextResponse.json({ result });
    }

    const summary = await runAllVerifiedMonitors();
    await recordAuditEvent(prisma, {
      organizationId: ctx.organizationId,
      actorUserId: ctx.userId,
      action: "regulatory.live_fetch_all_triggered",
      entityType: "RegulatorySource",
      entityId: "ALL_VERIFIED",
      metadata: { count: summary.length },
    });

    return NextResponse.json({ summary });
  } catch (err) {
    return handleRouteError(err);
  }
}
