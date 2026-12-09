export class AppError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: unknown;
  public readonly hint?: string;

  constructor(
    code: string,
    message: string,
    statusCode = 400,
    details?: unknown,
    hint?: string,
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
    this.hint = hint;
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Authentication required", hint?: string) {
    super("UNAUTHORIZED", message, 401, undefined, hint);
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = "You do not have permission to perform this action",
    hint?: string,
  ) {
    super("FORBIDDEN", message, 403, undefined, hint);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Resource not found", hint?: string) {
    super("NOT_FOUND", message, 404, undefined, hint);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, hint?: string) {
    super("CONFLICT", message, 409, undefined, hint);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown, hint?: string) {
    super("VALIDATION_ERROR", message, 422, details, hint);
  }
}
