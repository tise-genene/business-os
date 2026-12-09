import { describe, expect, it } from "vitest";
import { ZodError, z } from "zod";
import { toClientUiError } from "@/lib/api-client";
import { normalizeErrorToUi } from "@/lib/error-mapper";
import { ConflictError, ValidationError } from "@/lib/errors";
import { handleRouteError } from "@/lib/http";
import { parseEthiopianBankInput } from "@/modules/inbox/parser";

describe("Unified Client/Server Error Pipeline & Real Bank Statement CSV Parser", () => {
  it("parses real Ethiopian bank CSV exports containing top metadata banners, quoted amounts, and END OF RECORD footer", () => {
    const cbeStyleStatement = [
      "Commercial Bank of Ethiopia - Statement Export",
      "Account Number: 1000123456789, Currency: ETB",
      "================================================================================",
      "Transaction Date,Value Date,Description,Reference,Debit,Credit,Balance",
      '2026-12-09,2026-12-09,"Office Rent Bole Property",FT26343RENT,"27,000.00","","100,000.00"',
      '2026-12-09,2026-12-09,"Opening Balance","","0.00","0.00","127,000.00"',
      '2026-12-09,2026-12-09,"Client Advance Tuition Payment",FT26343TUIT,"","50,000.00","150,000.00"',
      "================================================================================",
      "END OF RECORD",
      "================================================================================",
    ].join("\n");

    const parsed = parseEthiopianBankInput(cbeStyleStatement);
    expect(parsed).toHaveLength(2);
    expect(parsed[0]?.externalRef).toBe("FT26343RENT");
    expect(parsed[0]?.amountEtb).toBe("27000.00");
    expect(parsed[0]?.direction).toBe("OUTFLOW");
    expect(parsed[1]?.externalRef).toBe("FT26343TUIT");
    expect(parsed[1]?.amountEtb).toBe("50000.00");
    expect(parsed[1]?.direction).toBe("INFLOW");
  });

  it("normalizes Zod field errors, domain conflicts, syntax errors, and raw technical strings into user-friendly payloads", async () => {
    // 1. Zod field-level validation error
    const schema = z.object({ slug: z.string().min(2) });
    let zodErr: ZodError | null = null;
    try {
      schema.parse({ slug: "e" });
    } catch (e) {
      zodErr = e as ZodError;
    }
    const resZod = handleRouteError(
      new ValidationError("Invalid organization details", zodErr!.flatten()),
    );
    expect(resZod.status).toBe(422);
    const zodBody = await resZod.json();
    expect(zodBody.error.userTitle).toBe("Please check the highlighted fields");
    expect(zodBody.error.userMessage).toContain("Slug:");
    expect(zodBody.error.fieldErrors.slug).toBeDefined();

    // 2. Duplicate / conflict error gets clear recovery hint
    const resConflict = handleRouteError(
      new ConflictError("Potential high-confidence duplicate payment already exists."),
    );
    expect(resConflict.status).toBe(409);
    const conflictBody = await resConflict.json();
    expect(conflictBody.error.userTitle).toBe("Possible duplicate transaction blocked");
    expect(conflictBody.error.hint).toContain("Reconcile");

    // 3. Raw unknown 500 hides stack/Prisma jargon cleanly
    const resUnknown = handleRouteError(
      new Error("PrismaClientKnownRequestError: SELECT * FROM JournalEntry failed"),
    );
    expect(resUnknown.status).toBe(500);
    const unknownBody = await resUnknown.json();
    expect(unknownBody.error.userMessage).not.toContain("PrismaClientKnownRequestError");
    expect(unknownBody.error.userMessage).toContain("No partial ledger changes");

    // 4. Client normalization handles non-JSON/null envelopes and raw parse errors cleanly
    const clientNetwork = normalizeErrorToUi({ message: "Failed to fetch" });
    expect(clientNetwork.title).toBe("Connection issue");
    expect(clientNetwork.hint).toBeDefined();

    const clientHtmlFallback = toClientUiError(null, 502, "Service temporarily unavailable");
    expect(clientHtmlFallback.message).toBe("Service temporarily unavailable");
  });
});
