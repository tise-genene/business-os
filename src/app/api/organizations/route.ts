import { NextRequest, NextResponse } from "next/server";
import { handleRouteError } from "@/lib/http";
import { createOrganization, listUserOrganizations } from "@/modules/identity/organization";
import { requireApiSession } from "@/modules/identity/request-context";

export async function GET() {
  try {
    const session = await requireApiSession();
    const memberships = await listUserOrganizations(session.userId);
    return NextResponse.json({ memberships });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await requireApiSession();
    const body = await request.json();
    const result = await createOrganization(session.userId, body, {
      sessionId: session.sessionId,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}
