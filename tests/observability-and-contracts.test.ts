import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { ZodError, z } from "zod";
import {
  accountingPostRequestSchema,
  apiErrorEnvelopeSchema,
  copilotPostRequestSchema,
  financePostRequestSchema,
  inboxPostRequestSchema,
  operationsPostRequestSchema,
  parseApiContract,
  taxPostRequestSchema,
} from "@/lib/api-contracts";
import { ConflictError, ForbiddenError, ValidationError } from "@/lib/errors";
import { handleRouteError, withApiObservability } from "@/lib/http";
import {
  classifyErrorSeverity,
  computeErrorFingerprint,
  getCorrelationId,
  redactSensitiveData,
  runWithCorrelation,
} from "@/lib/observability";

describe("Unified Observability & API Contract Enforcement", () => {
  it("redacts secrets from diagnostic logs, propagates correlation IDs, and groups errors with severity", async () => {
    const redacted = redactSensitiveData({
      passwordHash: "secret-hash-123",
      apiKey: "sk-live-9999",
      dbUrl: "postgresql://eagle:pass123@localhost:5432/prod",
      nested: { sessionToken: "tok_abc", safeNote: "ok" },
    }) as Record<string, unknown>;

    expect(redacted.passwordHash).toBe("[REDACTED]");
    expect(redacted.apiKey).toBe("[REDACTED]");
    expect(redacted.dbUrl).toBe("postgresql://[REDACTED]");
    expect((redacted.nested as Record<string, unknown>).sessionToken).toBe("[REDACTED]");
    expect((redacted.nested as Record<string, unknown>).safeNote).toBe("ok");

    expect(classifyErrorSeverity("INTERNAL_ERROR", 500)).toBe("CRITICAL");
    expect(classifyErrorSeverity("CONFLICT", 409)).toBe("HIGH");
    expect(classifyErrorSeverity("UNAUTHORIZED", 401)).toBe("MEDIUM");
    expect(classifyErrorSeverity("VALIDATION_ERROR", 422)).toBe("LOW");

    const fp1 = computeErrorFingerprint(
      "CONFLICT",
      "Duplicate expense FT12345 ETB 27000.00",
      "api/inbox",
    );
    const fp2 = computeErrorFingerprint(
      "CONFLICT",
      "Duplicate expense FT99999 ETB 12500.50",
      "api/inbox",
    );
    expect(fp1).toBe(fp2);

    await runWithCorrelation({ correlationId: "req_test123" }, async () => {
      expect(getCorrelationId()).toBe("req_test123");
    });

    const wrappedHandler = withApiObservability("api/test:POST", async () => {
      throw new ForbiddenError("Missing role");
    });
    const req = new NextRequest("http://localhost:3000/api/test", {
      method: "POST",
      headers: { "x-request-id": "req_trace_abc" },
    });
    const res = await wrappedHandler(req);
    expect(res.status).toBe(403);
    expect(res.headers.get("x-request-id")).toBe("req_trace_abc");
    const body = await res.json();
    expect(apiErrorEnvelopeSchema.safeParse(body).success).toBe(true);
    expect(body.error.requestId).toBe("req_trace_abc");
    expect(body.error.severity).toBe("HIGH");
  });

  it("validates API contract discriminated unions and preserves consistent error envelopes across error classes", async () => {
    // Contract enforcement rejects unknown actions & invalid fields
    expect(() =>
      parseApiContract(accountingPostRequestSchema, { action: "unknownAction" }),
    ).toThrow(ValidationError);

    expect(() =>
      parseApiContract(inboxPostRequestSchema, { action: "ingest", rawText: "x" }),
    ).toThrow(ValidationError);

    expect(() =>
      parseApiContract(financePostRequestSchema, { action: "recordExpense", vendorName: "A" }),
    ).toThrow(ValidationError);

    expect(() =>
      parseApiContract(operationsPostRequestSchema, { action: "createCustomer" }),
    ).toThrow(ValidationError);

    expect(() =>
      parseApiContract(copilotPostRequestSchema, { prompt: "a" }),
    ).toThrow(ValidationError);

    const validTax = parseApiContract(taxPostRequestSchema, {
      action: "evaluateWht",
      grossAmountEtb: "25000",
      supplyType: "GOODS",
    });
    expect(validTax.action).toBe("evaluateWht");

    // Contract validation across error responses
    const zodErr = (() => {
      try {
        z.object({ email: z.string().email() }).parse({ email: "bad" });
      } catch (e) {
        return e as ZodError;
      }
      return null;
    })();

    for (const err of [
      zodErr!,
      new ConflictError("Duplicate item"),
      new SyntaxError("Unexpected token"),
      new Error("DB error"),
    ]) {
      const res = handleRouteError(err, "contract-test");
      const json = await res.json();
      expect(apiErrorEnvelopeSchema.safeParse(json).success).toBe(true);
    }
  });
});
