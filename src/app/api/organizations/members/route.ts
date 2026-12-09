import { NextRequest, NextResponse } from "next/server";
import { handleRouteError } from "@/lib/http";
import {
  addMemberToOrganization,
  assignMemberRole,
  listOrganizationMembers,
  listOrganizationRoles,
} from "@/modules/identity/organization";
import { requireApiActorContext } from "@/modules/identity/request-context";

export async function GET() {
  try {
    const ctx = await requireApiActorContext();
    const [members, roles] = await Promise.all([
      listOrganizationMembers(ctx),
      listOrganizationRoles(ctx),
    ]);
    return NextResponse.json({ members, roles });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    const body = await request.json();
    const member = await addMemberToOrganization(ctx, body);
    return NextResponse.json({ member }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    const body = await request.json();
    const member = await assignMemberRole(ctx, body);
    return NextResponse.json({ member });
  } catch (err) {
    return handleRouteError(err);
  }
}
