import { NextResponse } from "next/server";
import { catalogPostRequestSchema, parseApiContract } from "@/lib/api-contracts";
import { withApiObservability } from "@/lib/http";
import { createCatalogItem, listCatalogItems } from "@/modules/catalog/service";
import { requireApiActorContext } from "@/modules/identity/request-context";

export const GET = withApiObservability("api/catalog:GET", async () => {
  const ctx = await requireApiActorContext();
  const items = await listCatalogItems(ctx);
  return NextResponse.json({ items });
});

export const POST = withApiObservability("api/catalog:POST", async (request) => {
  const ctx = await requireApiActorContext();
  const body = parseApiContract(
    catalogPostRequestSchema,
    await request.json(),
    "catalog item request",
  );
  const item = await createCatalogItem(ctx, body);
  return NextResponse.json({ item }, { status: 201 });
});
