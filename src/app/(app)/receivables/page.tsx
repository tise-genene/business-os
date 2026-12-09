import {
  listCashAccounts,
  listCustomerInvoices,
  listPayments,
} from "@/modules/finance/service";
import { requireServerActorContext } from "@/modules/identity/cookies";
import { hasPermission, PERMISSIONS } from "@/modules/identity/permissions";
import { listCustomers } from "@/modules/operations/service";
import { ReceivablesClient } from "./receivables-client";

export default async function ReceivablesPage() {
  const actor = await requireServerActorContext();
  const canWrite = hasPermission(actor.permissions, PERMISSIONS.FINANCE_WRITE);

  const [customers, cashAccounts, invoices, payments] = await Promise.all([
    listCustomers(actor).catch(() => []),
    listCashAccounts(actor).catch(() => []),
    listCustomerInvoices(actor).catch(() => []),
    listPayments(actor).catch(() => []),
  ]);

  return (
    <ReceivablesClient
      canWrite={canWrite}
      customers={customers.map((c) => ({ id: c.id, name: c.name }))}
      cashAccounts={cashAccounts.map((ca) => ({ id: ca.id, name: ca.name }))}
      invoices={invoices.map((inv) => ({
        id: inv.id,
        invoiceNumber: inv.invoiceNumber,
        customerName: inv.customer.name,
        totalEtb: inv.totalEtb.toString(),
        outstandingEtb: inv.outstandingEtb,
        status: inv.status,
      }))}
      payments={payments.map((p) => ({
        id: p.id,
        customerName: p.customer.name,
        amountEtb: p.amountEtb.toString(),
        paymentMethod: p.paymentMethod,
        receivedAt: p.receivedAt.toISOString().slice(0, 10),
        isAdvance: p.allocations[0]?.isAdvance ?? false,
        idempotencyKey: p.idempotencyKey,
      }))}
    />
  );
}
