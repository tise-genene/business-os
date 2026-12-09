import { ForbiddenError, UnauthorizedError } from "@/lib/errors";
import { resolveSession, type SessionInfo } from "./auth";
import { getSessionTokenFromCookies } from "./cookies";
import type { ActorContext } from "./permissions";

export async function requireApiSession(): Promise<SessionInfo> {
  const token = await getSessionTokenFromCookies();
  if (!token) {
    throw new UnauthorizedError();
  }
  const session = await resolveSession(token);
  if (!session) {
    throw new UnauthorizedError("Session expired or invalid.");
  }
  return session;
}

export async function requireApiActorContext(): Promise<ActorContext> {
  const session = await requireApiSession();
  if (!session.actorContext) {
    throw new ForbiddenError("No active organization selected for this session.");
  }
  return session.actorContext;
}
