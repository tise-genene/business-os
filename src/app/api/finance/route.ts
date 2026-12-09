import { NextResponse } from "next/server";
import { financePostRequestSchema, parseApiContract } from "@/lib/api-contracts";
import { withApiObservability } from "@/lib/http";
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

export const GET = withApiObservability("api/finance:GET", async () => {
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
});

export const POST = withApiObservability("api/finance:POST", async (request) => {
  const ctx = await requireApiActorContext();
  const body = parseApiContract(
    financePostRequestSchema,
    await request.json(),
    "finance request",
  );

  switch (body.action) {
    case "issueInvoice":
      return NextResponse.json(
        { invoice: await issueCustomerInvoice(ctx, body) },
        { status: 201 },
      );
    case "recordPayment":
      return NextResponse.json(await recordPayment(ctx, body), { status: 201 });
    case "payAccrual":
      return NextResponse.json(await payPayeeAccrual(ctx, body));
    case "recordExpense":
      return NextResponse.json(await recordExpense(ctx, body), { status: 201 });
  }
});
