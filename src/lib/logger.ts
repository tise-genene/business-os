import { getCorrelationId, redactSensitiveData } from "./observability";

type LogLevel = "info" | "warn" | "error";

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  correlationId?: string;
  message: string;
  context?: Record<string, unknown>;
}

function writeLog(
  level: LogLevel,
  message: string,
  context?: Record<string, unknown>,
): void {
  const correlationId = getCorrelationId();
  const safeContext = context
    ? (redactSensitiveData(context) as Record<string, unknown>)
    : undefined;

  const entry: LogEntry = {
    timestamp: new Date().toISOString(),
    level,
    ...(correlationId ? { correlationId } : {}),
    message: String(redactSensitiveData(message)),
    ...(safeContext ? { context: safeContext } : {}),
  };

  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export const logger = {
  info: (message: string, context?: Record<string, unknown>) =>
    writeLog("info", message, context),
  warn: (message: string, context?: Record<string, unknown>) =>
    writeLog("warn", message, context),
  error: (message: string, context?: Record<string, unknown>) =>
    writeLog("error", message, context),
};
