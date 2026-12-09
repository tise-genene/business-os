import { NextResponse } from "next/server";
import { AppError } from "./errors";
import { logger } from "./logger";

export function handleRouteError(err: unknown): NextResponse {
  if (err instanceof AppError) {
    return NextResponse.json(
      {
        error: {
          code: err.code,
          message: err.message,
          ...(err.details !== undefined ? { details: err.details } : {}),
        },
      },
      { status: err.statusCode },
    );
  }

  logger.error("Unhandled route error", {
    error: err instanceof Error ? err.message : String(err),
  });

  return NextResponse.json(
    {
      error: {
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred.",
      },
    },
    { status: 500 },
  );
}
