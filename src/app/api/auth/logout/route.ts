import { NextResponse } from "next/server";
import { handleRouteError } from "@/lib/http";
import { logoutSession } from "@/modules/identity/auth";
import { clearSessionCookie, getSessionTokenFromCookies } from "@/modules/identity/cookies";

export async function POST() {
  try {
    const token = await getSessionTokenFromCookies();
    if (token) {
      await logoutSession(token);
    }
    await clearSessionCookie();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
