import { NextRequest, NextResponse } from "next/server";
import { ValidationError } from "@/lib/errors";
import { handleRouteError } from "@/lib/http";
import { createAccount, listAccounts } from "@/modules/accounting/coa";
import {
  listJournalEntries,
  postJournalEntry,
  reverseJournalEntry,
} from "@/modules/accounting/journal";
import { getFinancialStatements } from "@/modules/accounting/reports";
import { requireApiActorContext } from "@/modules/identity/request-context";

export async function GET() {
  try {
    const ctx = await requireApiActorContext();
    const [accounts, journals, statements] = await Promise.all([
      listAccounts(ctx),
      listJournalEntries(ctx),
      getFinancialStatements(ctx),
    ]);
    return NextResponse.json({ accounts, journals, statements });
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
      case "createAccount":
        return NextResponse.json(
          { account: await createAccount(ctx, payload as never) },
          { status: 201 },
        );
      case "postJournal":
        return NextResponse.json(
          { journalEntry: await postJournalEntry(ctx, payload as never) },
          { status: 201 },
        );
      case "reverseJournal":
        return NextResponse.json(
          { journalEntry: await reverseJournalEntry(ctx, payload as never) },
          { status: 201 },
        );
      default:
        throw new ValidationError("Unknown accounting action");
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
