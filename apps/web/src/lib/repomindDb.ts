import "server-only";
import { createDb, type DbHandle } from "@repomind/db";
import { env } from "@/lib/env";

/**
 * The new-schema database (S04) over the Supabase transaction pooler: one connection per
 * serverless instance, no prepared statements (05 §6.4). Null until DATABASE_URL is configured.
 */
const cache = globalThis as typeof globalThis & { __repomindDb?: DbHandle };

export function getRepomindDb(): DbHandle | null {
  if (!env.DATABASE_URL) return null;
  cache.__repomindDb ??= createDb({ url: env.DATABASE_URL, mode: "pooled", applicationName: "repomind-web" });
  return cache.__repomindDb;
}
