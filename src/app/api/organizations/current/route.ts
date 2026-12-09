import { NextRequest, NextResponse } from "next/server";
import { handleRouteError } from "@/lib/http";
import {
  getOrganizationProfile,
  updateOrganizationProfile,
} from "@/modules/identity/organization";
import { requireApiActorContext } from "@/modules/identity/request-context";

export async function GET() {
  try {
    const ctx = await requireApiActorContext();
    const organization = await getOrganizationProfile(ctx);
    return NextResponse.json({ organization });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    const body = await request.json();
    const organization = await updateOrganizationProfile(ctx, body);
    return NextResponse.json({ organization });
  } catch (err) {
    return handleRouteError(err);
  }
}
