import { NextResponse } from "next/server";
import {
  copilotPatchRequestSchema,
  copilotPostRequestSchema,
  parseApiContract,
} from "@/lib/api-contracts";
import { withApiObservability } from "@/lib/http";
import {
  askCopilot,
  decideProposedAction,
  listCopilotSessions,
  listPendingProposedActions,
} from "@/modules/copilot/service";
import { requireApiActorContext } from "@/modules/identity/request-context";

export const GET = withApiObservability("api/copilot:GET", async () => {
  const ctx = await requireApiActorContext();
  const [sessions, proposedActions] = await Promise.all([
    listCopilotSessions(ctx),
    listPendingProposedActions(ctx),
  ]);
  return NextResponse.json({ sessions, proposedActions });
});

export const POST = withApiObservability("api/copilot:POST", async (request) => {
  const ctx = await requireApiActorContext();
  const body = parseApiContract(
    copilotPostRequestSchema,
    await request.json(),
    "copilot prompt",
  );
  const result = await askCopilot(ctx, body);
  return NextResponse.json(result);
});

export const PATCH = withApiObservability("api/copilot:PATCH", async (request) => {
  const ctx = await requireApiActorContext();
  const body = parseApiContract(
    copilotPatchRequestSchema,
    await request.json(),
    "copilot action decision",
  );
  const action = await decideProposedAction(ctx, body);
  return NextResponse.json({ action });
});
