import { normalizeErrorToUi, type NormalizedUiError } from "./error-mapper";

export interface ApiErrorEnvelope {
  error?: {
    code?: string;
    severity?: NormalizedUiError["severity"];
    fingerprint?: string;
    requestId?: string;
    message?: string;
    userTitle?: string;
    userMessage?: string;
    hint?: string;
    fieldErrors?: Record<string, string[]>;
    details?: unknown;
  };
}

export async function safeReadJson<T>(res: Response): Promise<T | null> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export function toClientUiError(
  payload: ApiErrorEnvelope | null,
  statusCode: number,
  fallbackMessage: string,
  headerRequestId?: string | null,
): NormalizedUiError {
  const requestId = payload?.error?.requestId ?? headerRequestId ?? undefined;
  if (payload?.error?.userMessage) {
    return {
      code: payload.error.code ?? "ERROR",
      severity: payload.error.severity ?? "LOW",
      fingerprint: payload.error.fingerprint ?? "client",
      ...(requestId ? { requestId } : {}),
      title: payload.error.userTitle ?? "Action could not be completed",
      message: payload.error.userMessage,
      hint: payload.error.hint,
      fieldErrors: payload.error.fieldErrors,
    };
  }

  return normalizeErrorToUi({
    code: payload?.error?.code,
    message: payload?.error?.message,
    hint: payload?.error?.hint,
    details: payload?.error?.details,
    statusCode,
    requestId,
    fallbackMessage,
  });
}

export type ApiRequestResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: NormalizedUiError };

export async function apiRequest<T>(
  url: string,
  options: RequestInit & { fallbackError?: string } = {},
): Promise<ApiRequestResult<T>> {
  const { fallbackError = "Could not complete request.", ...fetchInit } = options;
  try {
    const res = await fetch(url, {
      ...fetchInit,
      headers: {
        "Content-Type": "application/json",
        ...(fetchInit.headers ?? {}),
      },
    });
    const data = await safeReadJson<T & ApiErrorEnvelope>(res);
    if (!res.ok) {
      return {
        ok: false,
        error: toClientUiError(
          data,
          res.status,
          fallbackError,
          res.headers.get("x-request-id"),
        ),
      };
    }
    return { ok: true, data: (data ?? ({} as T)) };
  } catch (err) {
    return {
      ok: false,
      error: normalizeErrorToUi({
        message: err instanceof Error ? err.message : String(err),
        fallbackMessage: fallbackError,
      }),
    };
  }
}
