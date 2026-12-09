import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { normalizeErrorToUi } from "./error-mapper";
import { AppError } from "./errors";
import { logger } from "./logger";

export function handleRouteError(err: unknown): NextResponse {
  if (err instanceof AppError) {
    const normalized = normalizeErrorToUi({
      code: err.code,
      message: err.message,
      hint: err.hint,
      details: err.details,
      statusCode: err.statusCode,
    });
    return NextResponse.json(
      {
        error: {
          code: err.code,
          message: err.message,
          userTitle: normalized.title,
          userMessage: normalized.message,
          ...(normalized.hint ? { hint: normalized.hint } : {}),
          ...(normalized.fieldErrors ? { fieldErrors: normalized.fieldErrors } : {}),
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      },
      { status: err.statusCode },
    );
  }

  if (err instanceof ZodError) {
    const flattened = err.flatten();
    const normalized = normalizeErrorToUi({
      code: "VALIDATION_ERROR",
      message: "Invalid request fields",
      details: flattened,
      statusCode: 422,
    });
    return NextResponse.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: normalized.message,
          userTitle: normalized.title,
          userMessage: normalized.message,
          ...(normalized.hint ? { hint: normalized.hint } : {}),
          ...(normalized.fieldErrors ? { fieldErrors: normalized.fieldErrors } : {}),
          details: flattened,
        },
      },
      { status: 422 },
    );
  }

  if (err instanceof SyntaxError) {
    return NextResponse.json(
      {
        error: {
          code: "BAD_JSON",
          message: "Invalid JSON payload",
          userTitle: "Invalid request data",
          userMessage: "The submitted data was malformed.",
          hint: "Refresh the page and submit the form again.",
        },
      },
      { status: 400 },
    );
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      return NextResponse.json(
        {
          error: {
            code: "CONFLICT",
            message: "A record with this unique value already exists.",
            userTitle: "Duplicate record blocked",
            userMessage:
              "A record with the same unique reference, code, or identifier already exists.",
            hint: "Use a different reference or reconcile against the existing record.",
          },
        },
        { status: 409 },
      );
    }
    if (err.code === "P2003" || err.code === "P2025") {
      return NextResponse.json(
        {
          error: {
            code: "NOT_FOUND",
            message: "Referenced record was not found.",
            userTitle: "Linked record missing",
            userMessage:
              "One of the linked accounts, customers, or transactions no longer exists.",
            hint: "Refresh the page to reload current options and try again.",
          },
        },
        { status: 400 },
      );
    }
    if (err.code === "P1001" || err.code === "P1002") {
      return NextResponse.json(
        {
          error: {
            code: "DB_UNAVAILABLE",
            message: "Database connection unavailable",
            userTitle: "Database connection unavailable",
            userMessage: "The application cannot reach the local PostgreSQL database right now.",
            hint: "Verify PostgreSQL is running and try again.",
          },
        },
        { status: 503 },
      );
    }
  }

  logger.error("Unhandled route error", {
    error: err instanceof Error ? err.message : String(err),
  });

  const normalized = normalizeErrorToUi({
    code: "INTERNAL_ERROR",
    statusCode: 500,
  });

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred.",
        userTitle: normalized.title,
        userMessage: normalized.message,
        ...(normalized.hint ? { hint: normalized.hint } : {}),
      },
    },
    { status: 500 },
  );
}
