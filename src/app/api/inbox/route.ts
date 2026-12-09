import { NextResponse } from "next/server";
import { inboxPostRequestSchema, parseApiContract } from "@/lib/api-contracts";
import { withApiObservability } from "@/lib/http";
import { requireApiActorContext } from "@/modules/identity/request-context";
import {
  ignoreInboxItem,
  ingestToInbox,
  listInboxItems,
  postInboxItem,
} from "@/modules/inbox/service";
import { reconcileInboxWithExistingRecord } from "@/modules/reconciliation/service";

export const GET = withApiObservability("api/inbox:GET", async () => {
  const ctx = await requireApiActorContext();
  const items = await listInboxItems(ctx);
  return NextResponse.json({ items });
});

export const POST = withApiObservability("api/inbox:POST", async (request) => {
  const ctx = await requireApiActorContext();
  const body = parseApiContract(
    inboxPostRequestSchema,
    await request.json(),
    "inbox request",
  );

  switch (body.action) {
    case "ingest":
      return NextResponse.json(await ingestToInbox(ctx, body), { status: 201 });
    case "post":
      return NextResponse.json({ item: await postInboxItem(ctx, body) });
    case "reconcile":
      return NextResponse.json({
        item: await reconcileInboxWithExistingRecord(ctx, body),
      });
    case "ignore":
      return NextResponse.json({
        item: await ignoreInboxItem(ctx, body.inboxId),
      });
  }
});
