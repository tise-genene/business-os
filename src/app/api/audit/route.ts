import { NextRequest, NextResponse } from "next/server";
import { handleRouteError } from "@/lib/http";
import { listAuditEvents } from "@/modules/identity/audit";
import { requireApiActorContext } from "@/modules/identity/request-context";

export async function GET(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    const limitParam = request.nextUrl.searchParams.get("limit");
    const actionPrefix = request.nextUrl.searchParams.get("actionPrefix") ?? undefined;
    const events = await listAuditEvents(ctx, {
      limit: limitParam ? Number(limitParam) : 50,
      actionPrefix,
    });
    return NextResponse.json({ events });
  } catch (err) {
    return handleRouteError(err);
  }
}
