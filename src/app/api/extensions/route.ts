import { NextResponse } from "next/server";
import {
  extensionsPostRequestSchema,
  parseApiContract,
} from "@/lib/api-contracts";
import { withApiObservability } from "@/lib/http";
import {
  listInventoryStockSummary,
  recordInventoryMovement,
} from "@/modules/extensions/retail-inventory";
import {
  isExtensionEnabled,
  listOrganizationPolicies,
  listTenantExtensions,
  setTenantExtension,
  upsertOrganizationPolicy,
} from "@/modules/extensions/service";
import { requireApiActorContext } from "@/modules/identity/request-context";
import { getBusinessRealitySnapshot } from "@/modules/reality/engine";

export const GET = withApiObservability("api/extensions:GET", async () => {
  const ctx = await requireApiActorContext();
  const [extensions, policies, reality, retailEnabled] = await Promise.all([
    listTenantExtensions(ctx),
    listOrganizationPolicies(ctx),
    getBusinessRealitySnapshot(ctx),
    isExtensionEnabled(ctx.organizationId, "ext.retail_inventory"),
  ]);
  const retailStock = retailEnabled ? await listInventoryStockSummary(ctx) : [];
  return NextResponse.json({ extensions, policies, reality, retailStock });
});

export const POST = withApiObservability("api/extensions:POST", async (request) => {
  const ctx = await requireApiActorContext();
  const body = parseApiContract(
    extensionsPostRequestSchema,
    await request.json(),
    "extensions request",
  );

  switch (body.action) {
    case "setExtension":
      return NextResponse.json({ extension: await setTenantExtension(ctx, body) });
    case "upsertPolicy":
      return NextResponse.json({ policy: await upsertOrganizationPolicy(ctx, body) });
    case "recordInventoryMovement":
      return NextResponse.json(await recordInventoryMovement(ctx, body), {
        status: 201,
      });
  }
});
