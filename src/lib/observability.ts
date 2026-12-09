import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";

export {
  classifyErrorSeverity,
  computeErrorFingerprint,
  type ErrorSeverity,
} from "./error-classification";

interface CorrelationStore {
  correlationId: string;
  route?: string;
}

const correlationStorage = new AsyncLocalStorage<CorrelationStore>();

const SENSITIVE_KEY_PATTERN =
  /(password|passhash|secret|token|api[-_]?key|authorization|cookie|session|private[-_]?key|database[-_]?url)/i;

export function newCorrelationId(prefix = "req"): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

export function getCorrelationId(): string | undefined {
  return correlationStorage.getStore()?.correlationId;
}

export async function runWithCorrelation<T>(
  store: CorrelationStore,
  fn: () => Promise<T>,
): Promise<T> {
  return correlationStorage.run(store, fn);
}

/**
 * Redacts credentials, tokens, connection strings, and secrets from structured
 * diagnostic logs before writing stdout/stderr.
 */
export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 5) return "[TRUNCATED]";
  if (value === null || value === undefined) return value;

  if (typeof value === "string") {
    return value
      .replace(/postgresql:\/\/[^\s"'`]+/gi, "postgresql://[REDACTED]")
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, "Bearer [REDACTED]");
  }

  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactSensitiveData(item, depth + 1));
  }

  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(k)) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }

  return value;
}
