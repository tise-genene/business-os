import { NextRequest, NextResponse } from "next/server";
import { ValidationError } from "@/lib/errors";
import { handleRouteError } from "@/lib/http";
import { requireApiActorContext } from "@/modules/identity/request-context";
import {
  ignoreInboxItem,
  ingestToInbox,
  listInboxItems,
  postInboxItem,
} from "@/modules/inbox/service";
import { reconcileInboxWithExistingRecord } from "@/modules/reconciliation/service";

export async function GET() {
  try {
    const ctx = await requireApiActorContext();
    const items = await listInboxItems(ctx);
    return NextResponse.json({ items });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await requireApiActorContext();
    const body = await request.json();
    const { action, ...payload } = body as { action?: string; [k: string]: unknown };

    switch (action) {
      case "ingest":
        return NextResponse.json(await ingestToInbox(ctx, payload as never), {
          status: 201,
        });
      case "post":
        return NextResponse.json({
          item: await postInboxItem(ctx, payload as never),
        });
      case "reconcile":
        return NextResponse.json({
          item: await reconcileInboxWithExistingRecord(ctx, payload as never),
        });
      case "ignore":
        return NextResponse.json({
          item: await ignoreInboxItem(ctx, String(payload.inboxId ?? "")),
        });
      default:
        throw new ValidationError("Unknown inbox action");
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
