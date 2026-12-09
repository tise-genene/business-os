import { listAccounts } from "@/modules/accounting/coa";
import { listJournalEntries } from "@/modules/accounting/journal";
import { requireServerActorContext } from "@/modules/identity/cookies";
import { hasPermission, PERMISSIONS } from "@/modules/identity/permissions";
import { AccountingClient } from "./accounting-client";

export default async function AccountingPage() {
  const actor = await requireServerActorContext();
  const canPost = hasPermission(actor.permissions, PERMISSIONS.ACCOUNTING_POST);

  const [accounts, journals] = await Promise.all([
    listAccounts(actor),
    listJournalEntries(actor),
  ]);

  return (
    <AccountingClient
      canPost={canPost}
      accounts={accounts.map((a) => ({
        id: a.id,
        code: a.code,
        name: a.name,
        type: a.type,
        normalBalance: a.normalBalance,
      }))}
      journals={journals.map((j) => ({
        id: j.id,
        entryNumber: j.entryNumber,
        entryDate: j.entryDate.toISOString().slice(0, 10),
        description: j.description,
        sourceType: j.sourceType,
        status: j.status,
        lines: j.lines.map((l) => ({
          id: l.id,
          accountLabel: `${l.account.code} ${l.account.name}`,
          debitEtb: l.debitEtb.toString(),
          creditEtb: l.creditEtb.toString(),
        })),
      }))}
    />
  );
}
