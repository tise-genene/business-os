import { NextResponse } from "next/server";
import {
  accountingPostRequestSchema,
  parseApiContract,
} from "@/lib/api-contracts";
import { withApiObservability } from "@/lib/http";
import { createAccount, listAccounts } from "@/modules/accounting/coa";
import {
  listJournalEntries,
  postJournalEntry,
  reverseJournalEntry,
} from "@/modules/accounting/journal";
import { getFinancialStatements } from "@/modules/accounting/reports";
import { requireApiActorContext } from "@/modules/identity/request-context";

export const GET = withApiObservability("api/accounting:GET", async () => {
  const ctx = await requireApiActorContext();
  const [accounts, journals, statements] = await Promise.all([
    listAccounts(ctx),
    listJournalEntries(ctx),
    getFinancialStatements(ctx),
  ]);
  return NextResponse.json({ accounts, journals, statements });
});

export const POST = withApiObservability("api/accounting:POST", async (request) => {
  const ctx = await requireApiActorContext();
  const body = parseApiContract(
    accountingPostRequestSchema,
    await request.json(),
    "accounting request",
  );

  switch (body.action) {
    case "createAccount":
      return NextResponse.json(
        { account: await createAccount(ctx, body) },
        { status: 201 },
      );
    case "postJournal":
      return NextResponse.json(
        { journalEntry: await postJournalEntry(ctx, body) },
        { status: 201 },
      );
    case "reverseJournal":
      return NextResponse.json(
        { journalEntry: await reverseJournalEntry(ctx, body) },
        { status: 201 },
      );
  }
});
