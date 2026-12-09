import { NextRequest, NextResponse } from "next/server";
import { ValidationError } from "@/lib/errors";
import { handleRouteError } from "@/lib/http";
import {
  getExecutiveMetrics,
  issueCustomerInvoice,
  listCashAccounts,
  listCustomerInvoices,
  listExpenses,
  listPayeeAccruals,
  listPayments,
  payPayeeAccrual,
  recordExpense,
  recordPayment,
} from "@/modules/finance/service";
import { requireApiActorContext } from "@/modules/identity/request-context";

export async function GET() {
  try {
    const ctx = await requireApiActorContext();
    const [cashAccounts, invoices, payments, accruals, expenses, metrics] =
      await Promise.all([
        listCashAccounts(ctx),
        listCustomerInvoices(ctx),
        listPayments(ctx),
        listPayeeAccruals(ctx),
        listExpenses(ctx),
        getExecutiveMetrics(ctx),
      ]);
    return NextResponse.json({
      cashAccounts,
      invoices,
      payments,
      accruals,
      expenses,
      metrics,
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
      case "issueInvoice":
        return NextResponse.json(
          { invoice: await issueCustomerInvoice(ctx, payload as never) },
          { status: 201 },
        );
      case "recordPayment":
        return NextResponse.json(
          await recordPayment(ctx, payload as never),
          { status: 201 },
        );
      case "payAccrual":
        return NextResponse.json(await payPayeeAccrual(ctx, payload as never));
      case "recordExpense":
        return NextResponse.json(
          await recordExpense(ctx, payload as never),
          { status: 201 },
        );
      default:
        throw new ValidationError("Unknown finance action");
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
