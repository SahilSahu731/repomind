import { pino, type Logger } from "pino";

/**
 * JSON logs with the 05 §21 fields (service, version, job_id, job_kind, repo, duration_ms, error_code).
 * Never log tokens, cookies, Authorization headers, emails or private file paths (06 §6).
 */
export function createLogger(input: { level: string; workerId: string; version?: string }): Logger {
  return pino({
    level: input.level,
    base: { service: "worker", version: input.version ?? "dev", workerId: input.workerId },
    messageKey: "msg",
    redact: {
      paths: ["*.token", "*.authorization", "*.Authorization", "*.password", "*.secret", "*.email", "*.headers"],
      censor: "[redacted]",
    },
    timestamp: () => `,"ts":"${new Date().toISOString()}"`,
  });
}
