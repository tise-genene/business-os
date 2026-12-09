import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getServerEnv } from "@/lib/env";
import { resolveSession, type SessionInfo } from "./auth";
import type { ActorContext } from "./permissions";

export const SESSION_COOKIE_NAME = "ep_session";

export async function setSessionCookie(token: string, expiresAt: Date): Promise<void> {
  const cookieStore = await cookies();
  const env = getServerEnv();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function getSessionTokenFromCookies(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(SESSION_COOKIE_NAME)?.value ?? null;
}

export async function getOptionalSession(): Promise<SessionInfo | null> {
  const token = await getSessionTokenFromCookies();
  if (!token) {
    return null;
  }
  return resolveSession(token);
}

export async function requireAuthenticatedSession(): Promise<SessionInfo> {
  const session = await getOptionalSession();
  if (!session) {
    redirect("/login");
  }
  return session;
}

export async function requireServerActorContext(): Promise<ActorContext> {
  const session = await requireAuthenticatedSession();
  if (!session.actorContext) {
    redirect("/onboarding");
  }
  return session.actorContext;
}
