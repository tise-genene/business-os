import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { ZodError } from "zod";
import { normalizeErrorToUi } from "./error-mapper";
import { AppError } from "./errors";
import { logger } from "./logger";
import {
  computeErrorFingerprint,
  getCorrelationId,
  newCorrelationId,
  runWithCorrelation,
} from "./observability";

export function handleRouteError(
  err: unknown,
  area = "api",
  explicitRequestId?: string,
): NextResponse {
  const requestId = explicitRequestId ?? getCorrelationId() ?? newCorrelationId("req");

  const withHeaders = (res: NextResponse) => {
    res.headers.set("x-request-id", requestId);
    return res;
  };

  if (err instanceof AppError) {
    const normalized = normalizeErrorToUi({
      code: err.code,
      message: err.message,
      hint: err.hint,
      details: err.details,
      statusCode: err.statusCode,
      requestId,
      area,
    });
    if (err.statusCode >= 500) {
      logger.error("Application error", {
        area,
        code: err.code,
        severity: normalized.severity,
        fingerprint: normalized.fingerprint,
        error: err.message,
      });
    }
    return withHeaders(
      NextResponse.json(
        {
          error: {
            code: err.code,
            severity: normalized.severity,
            fingerprint: normalized.fingerprint,
            requestId,
            message: err.message,
            userTitle: normalized.title,
            userMessage: normalized.message,
            ...(normalized.hint ? { hint: normalized.hint } : {}),
            ...(normalized.fieldErrors ? { fieldErrors: normalized.fieldErrors } : {}),
            ...(err.details !== undefined ? { details: err.details } : {}),
          },
        },
        { status: err.statusCode },
      ),
    );
  }

  if (err instanceof ZodError) {
    const flattened = err.flatten();
    const normalized = normalizeErrorToUi({
      code: "VALIDATION_ERROR",
      message: "Invalid request fields",
      details: flattened,
      statusCode: 422,
      requestId,
      area,
    });
    return withHeaders(
      NextResponse.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            severity: normalized.severity,
            fingerprint: normalized.fingerprint,
            requestId,
            message: normalized.message,
            userTitle: normalized.title,
            userMessage: normalized.message,
            ...(normalized.hint ? { hint: normalized.hint } : {}),
            ...(normalized.fieldErrors ? { fieldErrors: normalized.fieldErrors } : {}),
            details: flattened,
          },
        },
        { status: 422 },
      ),
    );
  }

  if (err instanceof SyntaxError) {
    const fingerprint = computeErrorFingerprint("BAD_JSON", err.message, area);
    return withHeaders(
      NextResponse.json(
        {
          error: {
            code: "BAD_JSON",
            severity: "LOW",
            fingerprint,
            requestId,
            message: "Invalid JSON payload",
            userTitle: "Invalid request data",
            userMessage: "The submitted data was malformed.",
            hint: "Refresh the page and submit the form again.",
          },
        },
        { status: 400 },
      ),
    );
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      const fingerprint = computeErrorFingerprint("CONFLICT", err.code, area);
      return withHeaders(
        NextResponse.json(
          {
            error: {
              code: "CONFLICT",
              severity: "HIGH",
              fingerprint,
              requestId,
              message: "A record with this unique value already exists.",
              userTitle: "Duplicate record blocked",
              userMessage:
                "A record with the same unique reference, code, or identifier already exists.",
              hint: "Use a different reference or reconcile against the existing record.",
            },
          },
          { status: 409 },
        ),
      );
    }
    if (err.code === "P2003" || err.code === "P2025") {
      const fingerprint = computeErrorFingerprint("NOT_FOUND", err.code, area);
      return withHeaders(
        NextResponse.json(
          {
            error: {
              code: "NOT_FOUND",
              severity: "LOW",
              fingerprint,
              requestId,
              message: "Referenced record was not found.",
              userTitle: "Linked record missing",
              userMessage:
                "One of the linked accounts, customers, or transactions no longer exists.",
              hint: "Refresh the page to reload current options and try again.",
            },
          },
          { status: 400 },
        ),
      );
    }
    if (err.code === "P1001" || err.code === "P1002") {
      const fingerprint = computeErrorFingerprint("DB_UNAVAILABLE", err.code, area);
      logger.error("Database unreachable", { area, prismaCode: err.code, fingerprint });
      return withHeaders(
        NextResponse.json(
          {
            error: {
              code: "DB_UNAVAILABLE",
              severity: "CRITICAL",
              fingerprint,
              requestId,
              message: "Database connection unavailable",
              userTitle: "Database connection unavailable",
              userMessage:
                "The application cannot reach the local PostgreSQL database right now.",
              hint: "Verify PostgreSQL is running and try again.",
            },
          },
          { status: 503 },
        ),
      );
    }
  }

  const rawMsg = err instanceof Error ? err.message : String(err);
  const fingerprint = computeErrorFingerprint("INTERNAL_ERROR", rawMsg, area);

  logger.error("Unhandled route error", {
    area,
    severity: "CRITICAL",
    fingerprint,
    error: rawMsg,
  });

  const normalized = normalizeErrorToUi({
    code: "INTERNAL_ERROR",
    statusCode: 500,
    requestId,
    area,
  });

  return withHeaders(
    NextResponse.json(
      {
        error: {
          code: "INTERNAL_ERROR",
          severity: "CRITICAL",
          fingerprint,
          requestId,
          message: "An unexpected internal error occurred.",
          userTitle: normalized.title,
          userMessage: normalized.message,
          ...(normalized.hint ? { hint: normalized.hint } : {}),
        },
      },
      { status: 500 },
    ),
  );
}

/**
 * Wraps a Next.js Route Handler with correlation ID propagation, structured
 * request timing logs, x-request-id headers, and normalized error responses.
 */
export function withApiObservability(
  routeName: string,
  handler: (request: NextRequest, requestId: string) => Promise<NextResponse>,
) {
  return async (request: NextRequest): Promise<NextResponse> => {
    const requestId =
      request.headers.get("x-request-id")?.trim() || newCorrelationId("req");
    const startedAt = Date.now();

    return runWithCorrelation({ correlationId: requestId, route: routeName }, async () => {
      try {
        const res = await handler(request, requestId);
        res.headers.set("x-request-id", requestId);
        logger.info("api.request", {
          route: routeName,
          method: request.method,
          status: res.status,
          durationMs: Date.now() - startedAt,
        });
        return res;
      } catch (err) {
        const errRes = handleRouteError(err, routeName, requestId);
        logger.warn("api.request.failed", {
          route: routeName,
          method: request.method,
          status: errRes.status,
          durationMs: Date.now() - startedAt,
        });
        return errRes;
      }
    });
  };
}
