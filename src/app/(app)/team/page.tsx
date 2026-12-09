import {
  listCashAccounts,
  listPayeeAccruals,
} from "@/modules/finance/service";
import { requireServerActorContext } from "@/modules/identity/cookies";
import { hasPermission, PERMISSIONS } from "@/modules/identity/permissions";
import { listPayees, listPayoutPolicies } from "@/modules/operations/service";
import { TeamClient } from "./team-client";

export default async function TeamPage() {
  const actor = await requireServerActorContext();
  const canWriteOps = hasPermission(actor.permissions, PERMISSIONS.OPERATIONS_WRITE);
  const canApproveFinance = hasPermission(actor.permissions, PERMISSIONS.FINANCE_APPROVE);

  const [payees, policies, accruals, cashAccounts] = await Promise.all([
    listPayees(actor),
    listPayoutPolicies(actor).catch(() => []),
    listPayeeAccruals(actor).catch(() => []),
    listCashAccounts(actor).catch(() => []),
  ]);

  return (
    <TeamClient
      canWriteOps={canWriteOps}
      canApproveFinance={canApproveFinance}
      payees={payees.map((p) => ({
        id: p.id,
        fullName: p.fullName,
        phone: p.phone,
        payeeType: p.payeeType,
        roleTitle: p.roleTitle ?? "",
      }))}
      policies={policies.map((p) => ({
        id: p.id,
        name: p.name,
        calculationType: p.calculationType,
        companySharePercent: p.companySharePercent?.toString() ?? null,
        payeeSharePercent: p.payeeSharePercent?.toString() ?? null,
        fixedPayeeAmountEtb: p.fixedPayeeAmountEtb?.toString() ?? null,
        effectiveFrom: p.effectiveFrom.toISOString().slice(0, 10),
      }))}
      accruals={accruals.map((a) => ({
        id: a.id,
        payeeName: a.payee.fullName,
        description: a.description,
        grossValueEtb: a.grossValueEtb.toString(),
        companyMarginEtb: a.companyMarginEtb.toString(),
        payableEtb: a.payableEtb.toString(),
        status: a.status,
      }))}
      cashAccounts={cashAccounts.map((ca) => ({ id: ca.id, name: ca.name }))}
    />
  );
}
