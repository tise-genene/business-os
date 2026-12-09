import { NextRequest, NextResponse } from "next/server";
import { ValidationError } from "@/lib/errors";
import { handleRouteError } from "@/lib/http";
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

export async function GET() {
  try {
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
      case "createCustomer":
        return NextResponse.json(
          { customer: await createCustomer(ctx, payload as never) },
          { status: 201 },
        );
      case "createPayee":
        return NextResponse.json(
          { payee: await createPayee(ctx, payload as never) },
          { status: 201 },
        );
      case "createPayoutPolicy":
        return NextResponse.json(
          { policy: await createPayoutPolicy(ctx, payload as never) },
          { status: 201 },
        );
      case "createContract":
        return NextResponse.json(
          { contract: await createContract(ctx, payload as never) },
          { status: 201 },
        );
      case "scheduleDelivery":
        return NextResponse.json(
          { delivery: await scheduleDelivery(ctx, payload as never) },
          { status: 201 },
        );
      case "completeDelivery":
        return NextResponse.json(await completeDelivery(ctx, payload as never));
      default:
        throw new ValidationError("Unknown operations action");
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
