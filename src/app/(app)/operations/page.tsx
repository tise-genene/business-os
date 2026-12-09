import { requireServerActorContext } from "@/modules/identity/cookies";
import { hasPermission, PERMISSIONS } from "@/modules/identity/permissions";
import {
  listContracts,
  listCustomers,
  listDeliveries,
  listPayees,
  listPayoutPolicies,
} from "@/modules/operations/service";
import { OperationsClient } from "./operations-client";

export default async function OperationsPage() {
  const actor = await requireServerActorContext();
  const canWrite = hasPermission(actor.permissions, PERMISSIONS.OPERATIONS_WRITE);

  const [customers, payees, policies, contracts, deliveries] =
    await Promise.all([
      listCustomers(actor),
      listPayees(actor),
      listPayoutPolicies(actor).catch(() => []),
      listContracts(actor),
      listDeliveries(actor),
    ]);

  return (
    <OperationsClient
      canWrite={canWrite}
      customers={customers.map((c) => ({
        id: c.id,
        name: c.name,
        customerType: c.customerType,
        phone: c.phone,
      }))}
      payees={payees.map((p) => ({
        id: p.id,
        fullName: p.fullName,
        payeeType: p.payeeType,
      }))}
      policies={policies.map((p) => ({ id: p.id, name: p.name }))}
      contracts={contracts.map((c) => ({
        id: c.id,
        customerName: c.customer.name,
        payeeName: c.payee?.fullName ?? null,
        title: c.title,
        unitLabel: c.unitLabel,
        unitPriceEtb: c.unitPriceEtb.toString(),
        billingModel: c.billingModel,
      }))}
      deliveries={deliveries.map((d) => ({
        id: d.id,
        customerName: d.contract.customer.name,
        payeeName: d.contract.payee?.fullName ?? null,
        title: d.contract.title,
        unitLabel: d.contract.unitLabel,
        quantity: d.quantity.toString(),
        status: d.status,
        companyMarginEtb: d.accrual?.companyMarginEtb.toString() ?? null,
        payableEtb: d.accrual?.payableEtb.toString() ?? null,
      }))}
    />
  );
}
