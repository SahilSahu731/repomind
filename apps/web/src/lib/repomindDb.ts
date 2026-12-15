import "server-only";
import { createDb, type DbHandle } from "@repomind/db";
import { env } from "@/lib/env";

/**
 * The new-schema database (S04) over the Supabase transaction pooler, with no prepared statements
 * (05 §6.4). Null until DATABASE_URL is configured.
 *
 * Pool size: one connection per serverless instance on Vercel, where every request gets its own
 * instance. A long-lived server (`next dev`, `next start`) serves every request from one process,
 * so a single connection would queue all queries behind each other, and one stuck query would
 * stall the whole site; it gets a small pool instead.
 */
const POOL_MAX = process.env.VERCEL ? 1 : 5;

/**
 * Seconds to wait for a connection. postgres.js waits this long on every query while the database
 * is unreachable, so it is short on the web (pages and the API must answer quickly). The worker
 * keeps the 10 s default.
 */
const CONNECT_TIMEOUT_S = 4;

const cache = globalThis as typeof globalThis & { __repomindDb?: { key: string; handle: DbHandle } };

export function getRepomindDb(): DbHandle | null {
  if (!env.DATABASE_URL) return null;
  // Keyed by its settings so a dev reload with new settings doesn't keep reusing the old pool.
  const key = `${env.DATABASE_URL}|${POOL_MAX}`;
  if (cache.__repomindDb?.key !== key) {
    const stale = cache.__repomindDb?.handle;
    cache.__repomindDb = {
      key,
      handle: createDb({ url: env.DATABASE_URL, mode: "pooled", max: POOL_MAX, applicationName: "repomind-web", connectTimeoutSeconds: CONNECT_TIMEOUT_S }),
    };
    void stale?.close().catch(() => undefined);
  }
  return cache.__repomindDb.handle;
}
