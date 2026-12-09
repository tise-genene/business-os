import { NextRequest, NextResponse } from "next/server";
import { handleRouteError } from "@/lib/http";
import { requireApiActorContext } from "@/modules/identity/request-context";
import {
  approveOrRejectDocument,
  listRegulatoryDocuments,
  registerRegulatoryDocument,
} from "@/modules/regulatory/review";

export async function GET() {
  try {
    const ctx = await requireApiActorContext();
    const documents = await listRegulatoryDocuments(ctx);
    return NextResponse.json({ documents });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    const body = await request.json();
    const document = await registerRegulatoryDocument(ctx, body);
    return NextResponse.json({ document }, { status: 201 });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    const body = await request.json();
    const document = await approveOrRejectDocument(ctx, body);
    return NextResponse.json({ document });
  } catch (err) {
    return handleRouteError(err);
  }
}
