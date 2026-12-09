import { NextRequest, NextResponse } from "next/server";
import { handleRouteError } from "@/lib/http";
import { requireApiActorContext } from "@/modules/identity/request-context";
import {
  createRegulatorySource,
  listRegulatorySources,
  verifyRegulatorySource,
} from "@/modules/regulatory/registry";

export async function GET() {
  try {
    const ctx = await requireApiActorContext();
    const sources = await listRegulatorySources(ctx);
    return NextResponse.json({ sources });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    const body = await request.json();
    const source = await createRegulatorySource(ctx, body);
    return NextResponse.json({ source }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    const body = await request.json();
    const source = await verifyRegulatorySource(ctx, body);
    return NextResponse.json({ source });
  } catch (err) {
    return handleRouteError(err);
  }
}
