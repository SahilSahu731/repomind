/**
 * A short-lived "the database is down" flag for the web app. postgres.js waits for the full connect
 * timeout on every query while the database is unreachable; after one failure, callers check
 * `dbRecentlyDown()` and answer UPSTREAM_UNAVAILABLE at once instead.
 */
const state = globalThis as typeof globalThis & { __repomindDbDownAt?: number };

/** After a connection failure, report the database as down for this long instead of waiting again. */
const DOWN_FOR_MS = 15_000;

const CONNECTION_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "ENOTFOUND", "EAI_AGAIN", "CONNECT_TIMEOUT", "CONNECTION_CLOSED", "CONNECTION_ENDED"]);

/** A database or network outage (anywhere in the cause chain), not a bug. */
export function isConnectionError(error: unknown): boolean {
  for (let e = error as { code?: unknown; cause?: unknown } | undefined, i = 0; e && i < 5; e = e.cause as typeof e, i++) {
    if (typeof e.code === "string" && CONNECTION_CODES.has(e.code)) return true;
  }
  return false;
}

/** Remember a connection failure, so the next requests fail fast instead of each waiting for a timeout. */
export function noteDbError(error: unknown, now = Date.now()): void {
  if (isConnectionError(error)) state.__repomindDbDownAt = now;
}

/** True for a short while after a connection failure. */
export function dbRecentlyDown(now = Date.now()): boolean {
  const at = state.__repomindDbDownAt;
  return at !== undefined && now - at < DOWN_FOR_MS;
}

