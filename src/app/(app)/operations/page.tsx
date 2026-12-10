import { listCatalogItems } from "@/modules/catalog/service";
import { listInventoryStockSummary } from "@/modules/extensions/retail-inventory";
import {
  getTenantTerminology,
  isExtensionEnabled,
} from "@/modules/extensions/service";
import { listCashAccounts } from "@/modules/finance/service";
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
  const canWriteFinance = hasPermission(actor.permissions, PERMISSIONS.FINANCE_WRITE);

  const retailEnabled = await isExtensionEnabled(
    actor.organizationId,
    "ext.retail_inventory",
  );

  const [
    customers,
    payees,
    policies,
    contracts,
    deliveries,
    catalogItems,
    terminology,
    cashAccounts,
    retailStock,
  ] = await Promise.all([
    listCustomers(actor),
    listPayees(actor),
    listPayoutPolicies(actor).catch(() => []),
    listContracts(actor),
    listDeliveries(actor),
    listCatalogItems(actor).catch(() => []),
    getTenantTerminology(actor.organizationId),
    listCashAccounts(actor).catch(() => []),
    retailEnabled ? listInventoryStockSummary(actor).catch(() => []) : Promise.resolve([]),
  ]);

  return (
    <OperationsClient
      canWrite={canWrite}
      canWriteFinance={canWriteFinance}
      terminology={terminology}
      retailEnabled={retailEnabled}
      retailStock={retailStock}
      catalogItems={catalogItems.map((item) => ({
        id: item.id,
        sku: item.sku,
        name: item.name,
        itemType: item.itemType,
        unitLabel: item.unitLabel,
        unitPriceEtb: item.unitPriceEtb.toString(),
      }))}
      cashAccounts={cashAccounts.map((c) => ({ id: c.id, name: c.name }))}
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
