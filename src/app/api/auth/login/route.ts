import { NextRequest, NextResponse } from "next/server";
import { handleRouteError } from "@/lib/http";
import { loginUser } from "@/modules/identity/auth";
import { setSessionCookie } from "@/modules/identity/cookies";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const ipAddress = request.headers.get("x-forwarded-for");
    const userAgent = request.headers.get("user-agent");

    const result = await loginUser(body, { ipAddress, userAgent });
    await setSessionCookie(result.sessionToken, result.expiresAt);

    return NextResponse.json({
      user: result.user,
      activeOrganizationId: result.activeOrganizationId,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
