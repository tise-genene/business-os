import { NextResponse } from "next/server";
import { getOptionalSession } from "@/modules/identity/cookies";

export async function GET() {
  const session = await getOptionalSession();
  if (!session) {
    return NextResponse.json({ authenticated: false }, { status: 200 });
  }
  return NextResponse.json({
    authenticated: true,
    user: {
      id: session.userId,
      email: session.email,
      fullName: session.fullName,
    },
    activeOrganizationId: session.activeOrganizationId,
    actorContext: session.actorContext,
  });
}
