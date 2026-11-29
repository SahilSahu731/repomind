import { pino, type Logger } from "pino";

/** JSON logger. Log at boundaries (job start/finish, external calls), never secrets (06 §6). */
export function createLogger(input: { level: string; workerId: string }): Logger {
  return pino({
    level: input.level,
    base: { service: "worker", workerId: input.workerId },
    redact: { paths: ["*.token", "*.authorization", "*.password", "*.secret"], censor: "[redacted]" },
    timestamp: pino.stdTimeFunctions.isoTime,
  });
}
