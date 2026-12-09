export type ErrorSeverity = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export function classifyErrorSeverity(
  code: string,
  statusCode?: number,
): ErrorSeverity {
  if (statusCode !== undefined && statusCode >= 500) return "CRITICAL";
  if (code === "DB_UNAVAILABLE" || code === "INTERNAL_ERROR") return "CRITICAL";
  if (code === "FORBIDDEN" || code === "CONFLICT" || statusCode === 409) {
    return "HIGH";
  }
  if (code === "UNAUTHORIZED" || statusCode === 401 || statusCode === 403) {
    return "MEDIUM";
  }
  return "LOW";
}

/**
 * Pure isomorphic FNV-1a 64-bit-paired fingerprint so client & server share
 * deterministic error grouping with zero Node.js builtin dependencies.
 */
export function computeErrorFingerprint(
  code: string,
  message: string,
  area = "app",
): string {
  const normalizedMsg = message
    .toLowerCase()
    .replace(/\b[0-9a-f]{8,}\b/g, "<id>")
    .replace(/\bc[a-z0-9]{20,}\b/g, "<cuid>")
    .replace(/\d+(?:\.\d+)?/g, "<n>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

  const input = `${area}:${code}:${normalizedMsg}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (
    (h1 >>> 0).toString(16).padStart(8, "0") +
    (h2 >>> 0).toString(16).padStart(4, "0").slice(0, 4)
  );
}
