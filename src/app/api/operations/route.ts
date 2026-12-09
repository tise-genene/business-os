import { NextResponse } from "next/server";
import {
  operationsPostRequestSchema,
  parseApiContract,
} from "@/lib/api-contracts";
import { withApiObservability } from "@/lib/http";
import { requireApiActorContext } from "@/modules/identity/request-context";
import {
  completeDelivery,
  createContract,
  createCustomer,
  createPayee,
  createPayoutPolicy,
  listContracts,
  listCustomers,
  listDeliveries,
  listPayees,
  listPayoutPolicies,
  scheduleDelivery,
} from "@/modules/operations/service";

export const GET = withApiObservability("api/operations:GET", async () => {
  const ctx = await requireApiActorContext();
  const [customers, payees, payoutPolicies, contracts, deliveries] =
    await Promise.all([
      listCustomers(ctx),
      listPayees(ctx),
      listPayoutPolicies(ctx),
      listContracts(ctx),
      listDeliveries(ctx),
    ]);
  return NextResponse.json({
    customers,
    payees,
    payoutPolicies,
    contracts,
    deliveries,
  });
});

export const POST = withApiObservability("api/operations:POST", async (request) => {
  const ctx = await requireApiActorContext();
  const body = parseApiContract(
    operationsPostRequestSchema,
    await request.json(),
    "operations request",
  );

  switch (body.action) {
    case "createCustomer":
      return NextResponse.json(
        { customer: await createCustomer(ctx, body) },
        { status: 201 },
      );
    case "createPayee":
      return NextResponse.json(
        { payee: await createPayee(ctx, body) },
        { status: 201 },
      );
    case "createPayoutPolicy":
      return NextResponse.json(
        { policy: await createPayoutPolicy(ctx, body) },
        { status: 201 },
      );
    case "createContract":
      return NextResponse.json(
        { contract: await createContract(ctx, body) },
        { status: 201 },
      );
    case "scheduleDelivery":
      return NextResponse.json(
        { delivery: await scheduleDelivery(ctx, body) },
        { status: 201 },
      );
    case "completeDelivery":
      return NextResponse.json(await completeDelivery(ctx, body));
  }
});
