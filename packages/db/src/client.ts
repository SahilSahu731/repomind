import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index";

/**
 * Database connections (05 §6.4, RM-0403).
 * - `pooled`: the Supabase transaction pooler (port 6543) for serverless web functions.
 *   Prepared statements don't survive transaction pooling, so `prepare: false`.
 * - `direct`: a session connection for the worker (LISTEN/NOTIFY, advisory locks) and migrations.
 */
export type ConnectionMode = "pooled" | "direct";

export type Db = PostgresJsDatabase<typeof schema>;
/** A Drizzle transaction handle; every data-access function accepts a Db or a Tx. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Executor = Db | Tx;

export interface DbOptions {
  url: string;
  mode: ConnectionMode;
  /** Pool size. Defaults: 1 pooled (one per serverless instance), 10 direct. */
  max?: number;
  /** Shown in pg_stat_activity. */
  applicationName?: string;
  /** Seconds to wait for a connection before a query fails with CONNECT_TIMEOUT. Default 10. */
  connectTimeoutSeconds?: number;
}

export interface DbHandle {
  db: Db;
  /** The underlying postgres.js client (LISTEN, raw SQL in tests). */
  sql: postgres.Sql;
  mode: ConnectionMode;
  close(): Promise<void>;
}

export function createDb(options: DbOptions): DbHandle {
  const pooled = options.mode === "pooled";
  const sql = postgres(options.url, {
    max: options.max ?? (pooled ? 1 : 10),
    prepare: !pooled,
    idle_timeout: pooled ? 20 : 60,
    connect_timeout: options.connectTimeoutSeconds ?? 10,
    // postgres.js waits longer after every failed connect, up to 20 s, and queries queue behind that
    // wait. A web request must fail fast instead, so the page can show what it has; the worker can wait.
    ...(pooled ? { backoff: () => 0.5 } : {}),
    // Keep logs quiet: NOTICEs from `create extension if not exists` and friends.
    onnotice: () => undefined,
    connection: { application_name: options.applicationName ?? `repomind-${options.mode}` },
  });
  const db = drizzle(sql, { schema, casing: "snake_case" });
  return { db, sql, mode: options.mode, close: () => sql.end({ timeout: 5 }) };
}

/** Runs `fn` in one transaction; it commits when `fn` resolves and rolls back when it throws. */
export function withTransaction<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(fn);
}
