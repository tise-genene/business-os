import {
  classifyErrorSeverity,
  computeErrorFingerprint,
  type ErrorSeverity,
} from "./error-classification";

export interface NormalizedUiError {
  code: string;
  severity: ErrorSeverity;
  fingerprint: string;
  requestId?: string;
  title: string;
  message: string;
  hint?: string;
  fieldErrors?: Record<string, string[]>;
}

const KNOWN_ERROR_RULES: Array<{
  pattern: RegExp;
  build: (rawMessage: string) => Partial<NormalizedUiError>;
}> = [
  {
    pattern: /could not detect any etb amount|no readable transactions/i,
    build: () => ({
      title: "No transactions detected",
      message:
        "We couldn't find any readable ETB amounts or transaction rows in that text or file.",
      hint: "For bank CSV/TXT statements, include the column header row (Date, Description, Debit/Credit or Amount) plus transaction rows. Or paste a CBE / Telebirr SMS alert.",
    }),
  },
  {
    pattern: /uncertain|must choose|cannot be posted blindly/i,
    build: () => ({
      title: "Classification required before posting",
      message:
        "This transaction could be a transfer, loan, owner contribution, refund, or vendor payment.",
      hint: "Select the exact Transaction Classification above to enable posting, or keep it pending until clarified.",
    }),
  },
  {
    pattern: /high-confidence duplicate|potential duplicate/i,
    build: (raw) => ({
      title: "Possible duplicate transaction blocked",
      message: raw,
      hint: "Click 'Reconcile (Prevent Duplicate Posting)' to link this bank line to the existing record, or click 'Not a Duplicate — Post Anyway' if it is truly separate.",
    }),
  },
  {
    pattern: /idempotencykey|already exists/i,
    build: (raw) => ({
      title: "Duplicate submission prevented",
      message: raw,
      hint: "This record was already saved or shares an identifier already in use.",
    }),
  },
  {
    pattern: /internal transfer requires|source and target cash/i,
    build: (raw) => ({
      title: "Select both transfer accounts",
      message: raw,
      hint: "Pick a different source and destination cash/bank account for own-account transfers.",
    }),
  },
  {
    pattern: /authentication required|session.*expired|unauthorized/i,
    build: () => ({
      title: "Sign-in required",
      message: "Your session has expired or you are not signed in.",
      hint: "Sign in again to continue.",
    }),
  },
  {
    pattern: /do not have permission|forbidden/i,
    build: (raw) => ({
      title: "Permission required",
      message: raw,
      hint: "Ask your organization Owner or Administrator for access under Settings & Access.",
    }),
  },
  {
    pattern: /failed to fetch|networkerror|load failed|network error|econnrefused/i,
    build: () => ({
      title: "Connection issue",
      message: "Could not reach the application server.",
      hint: "Verify the server is running and your network connection is active, then try again.",
    }),
  },
  {
    pattern: /unexpected token|json\.parse|is not valid json/i,
    build: () => ({
      title: "Unexpected server response",
      message: "The server returned an unreadable response instead of data.",
      hint: "Refresh the page or check the server terminal logs if this persists.",
    }),
  },
];

function extractFieldErrors(details: unknown): Record<string, string[]> | undefined {
  if (!details || typeof details !== "object") return undefined;
  const candidate = (details as { fieldErrors?: unknown }).fieldErrors;
  if (!candidate || typeof candidate !== "object") return undefined;

  const cleaned: Record<string, string[]> = {};
  for (const [key, val] of Object.entries(candidate)) {
    if (Array.isArray(val)) {
      const msgs = val.filter((x): x is string => typeof x === "string" && x.length > 0);
      if (msgs.length > 0) cleaned[key] = msgs;
    }
  }
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

function humanizeFieldName(field: string): string {
  return field
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/_/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}

export function normalizeErrorToUi(input: {
  code?: string;
  message?: string;
  hint?: string;
  details?: unknown;
  statusCode?: number;
  requestId?: string;
  area?: string;
  fallbackTitle?: string;
  fallbackMessage?: string;
}): NormalizedUiError {
  const code = input.code ?? "ERROR";
  const rawMessage = (input.message ?? "").trim();
  const fieldErrors = extractFieldErrors(input.details);
  const severity = classifyErrorSeverity(code, input.statusCode);
  const fingerprint = computeErrorFingerprint(code, rawMessage, input.area ?? "app");

  if (fieldErrors) {
    const summaryParts = Object.entries(fieldErrors)
      .slice(0, 3)
      .map(([field, errs]) => `${humanizeFieldName(field)}: ${errs[0]}`);
    return {
      code,
      severity,
      fingerprint,
      ...(input.requestId ? { requestId: input.requestId } : {}),
      title: input.fallbackTitle ?? "Please check the highlighted fields",
      message:
        summaryParts.length > 0
          ? summaryParts.join(" · ")
          : rawMessage || "Some fields need valid values.",
      hint: input.hint ?? "Correct the indicated fields and submit again.",
      fieldErrors,
    };
  }

  for (const rule of KNOWN_ERROR_RULES) {
    if (rawMessage && rule.pattern.test(rawMessage)) {
      const mapped = rule.build(rawMessage);
      return {
        code,
        severity,
        fingerprint,
        ...(input.requestId ? { requestId: input.requestId } : {}),
        title: mapped.title ?? "Action could not be completed",
        message: mapped.message ?? rawMessage,
        hint: input.hint ?? mapped.hint,
      };
    }
  }

  // Hide raw technical phrases if leaked in unexpected 500s
  const looksTechnical =
    /prisma|stack|syntaxerror|typeerror|referenceerror|select\s+.*\s+from|econnreset/i.test(
      rawMessage,
    );
  if (looksTechnical || input.statusCode === 500) {
    return {
      code: code === "ERROR" ? "INTERNAL_ERROR" : code,
      severity: "CRITICAL",
      fingerprint,
      ...(input.requestId ? { requestId: input.requestId } : {}),
      title: "Something went wrong on our side",
      message:
        input.fallbackMessage ??
        "The request could not be completed right now. No partial ledger changes were saved.",
      hint:
        input.hint ??
        "Try again in a moment, or share the Reference ID with support if it persists.",
    };
  }

  const defaultTitle =
    input.statusCode === 401
      ? "Sign-in required"
      : input.statusCode === 403
        ? "Permission denied"
        : input.statusCode === 404
          ? "Record not found"
          : input.statusCode === 409
            ? "Conflict detected"
            : input.statusCode === 422
              ? "Validation check"
              : input.fallbackTitle ?? "Could not complete action";

  return {
    code,
    severity,
    fingerprint,
    ...(input.requestId ? { requestId: input.requestId } : {}),
    title: defaultTitle,
    message: rawMessage || input.fallbackMessage || "Please review your inputs and try again.",
    ...(input.hint ? { hint: input.hint } : {}),
  };
}
