import {
  listCopilotSessions,
  listPendingProposedActions,
} from "@/modules/copilot/service";
import { requireServerActorContext } from "@/modules/identity/cookies";
import { hasPermission, PERMISSIONS } from "@/modules/identity/permissions";
import { CopilotClient } from "./copilot-client";

export default async function CopilotPage() {
  const actor = await requireServerActorContext();
  const canQuery = hasPermission(actor.permissions, PERMISSIONS.COPILOT_QUERY);
  const canApprove = hasPermission(actor.permissions, PERMISSIONS.COPILOT_APPROVE);

  const [sessions, proposedActions] = canQuery
    ? await Promise.all([
        listCopilotSessions(actor),
        listPendingProposedActions(actor),
      ])
    : [[], []];

  const latestSession = sessions[0] ?? null;

  return (
    <CopilotClient
      canQuery={canQuery}
      canApprove={canApprove}
      initialSessionId={latestSession?.id ?? null}
      initialMessages={
        latestSession?.messages.map((m) => ({
          id: m.id,
          role: m.role,
          content: m.content,
        })) ?? []
      }
      proposedActions={proposedActions.map((a) => ({
        id: a.id,
        actionType: a.actionType,
        summary: a.summary,
        status: a.status,
        requestedByName: a.requestedBy.fullName,
      }))}
    />
  );
}
