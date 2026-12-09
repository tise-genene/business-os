import { NextRequest, NextResponse } from "next/server";
import { handleRouteError } from "@/lib/http";
import {
  askCopilot,
  decideProposedAction,
  listCopilotSessions,
  listPendingProposedActions,
} from "@/modules/copilot/service";
import { requireApiActorContext } from "@/modules/identity/request-context";

export async function GET() {
  try {
    const ctx = await requireApiActorContext();
    const [sessions, proposedActions] = await Promise.all([
      listCopilotSessions(ctx),
      listPendingProposedActions(ctx),
    ]);
    return NextResponse.json({ sessions, proposedActions });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    const body = await request.json();
    const result = await askCopilot(ctx, body);
    return NextResponse.json(result);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    const body = await request.json();
    const action = await decideProposedAction(ctx, body);
    return NextResponse.json({ action });
  } catch (err) {
    return handleRouteError(err);
  }
}
