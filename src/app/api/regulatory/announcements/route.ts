import { NextRequest, NextResponse } from "next/server";
import { handleRouteError } from "@/lib/http";
import { requireApiActorContext } from "@/modules/identity/request-context";
import {
  listPendingAnnouncements,
  reviewAnnouncement,
} from "@/modules/regulatory/review";

export async function GET() {
  try {
    const ctx = await requireApiActorContext();
    const announcements = await listPendingAnnouncements(ctx);
    return NextResponse.json({ announcements });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    const body = await request.json();
    const announcement = await reviewAnnouncement(ctx, body);
    return NextResponse.json({ announcement });
  } catch (err) {
    return handleRouteError(err);
  }
}
