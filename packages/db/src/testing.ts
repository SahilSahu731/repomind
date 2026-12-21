import { createHash, randomBytes } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { afterAll, beforeAll, describe } from "vitest";
import { createDb, type DbHandle } from "./client";
import { MIGRATIONS_FOLDER, runMigrations } from "./migrate";

/**
 * Integration-test databases (RM-0404), shared by every package's tests as `@repomind/db/testing`. Set TEST_DATABASE_URL to a server you may create databases
 * on (e.g. postgres://repomind:repomind@localhost:5432/postgres from docker-compose.dev.yml).
 * A template database is migrated once per migration set; each test file gets a fresh clone.
 *
 * TEST_DATABASE_SHARED=1 uses TEST_DATABASE_URL itself, truncated between files, for servers that
 * can't create databases (run with --no-file-parallelism).
 * REPOMIND_INTEGRATION=1 turns a missing TEST_DATABASE_URL into a failure instead of a skip.
 */

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
const SHARED = process.env.TEST_DATABASE_SHARED === "1";

if (!TEST_DATABASE_URL && process.env.REPOMIND_INTEGRATION === "1")
  throw new Error("REPOMIND_INTEGRATION=1 but TEST_DATABASE_URL is not set");

/** `describe` when a test database is configured, `describe.skip` otherwise. */
export const describeDb: typeof describe.skip = TEST_DATABASE_URL ? describe : describe.skip;

const withDatabase = (url: string, name: string): string => {
  const u = new URL(url);
  u.pathname = `/${name}`;
  return u.toString();
};

function migrationsHash(): string {
  const hash = createHash("sha256");
  for (const file of readdirSync(MIGRATIONS_FOLDER).filter((f) => f.endsWith(".sql")).sort())
    hash.update(file).update(readFileSync(join(MIGRATIONS_FOLDER, file)));
  return hash.digest("hex").slice(0, 12);
}

const TABLES = [
  "worker_heartbeats",
  "audit_log",
  "installation_repositories",
  "user_installations",
  "github_installations",
  "webhook_deliveries",
  "jobs",
  "repository_refs",
  "snapshots",
  "repositories",
  "user_github_tokens",
  "users",
];

async function prepareShared(url: string): Promise<void> {
  await runMigrations(url);
  const sql = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    await sql.unsafe(`truncate ${TABLES.join(", ")} cascade`);
  } finally {
    await sql.end();
  }
}

async function cloneFromTemplate(url: string): Promise<{ url: string; drop: () => Promise<void> }> {
  const template = `repomind_tpl_${migrationsHash()}`;
  const admin = postgres(url, { max: 1, onnotice: () => undefined });
  try {
    // One file builds the template; the others wait on the lock and find it ready.
    await admin`select pg_advisory_lock(424242)`;
    const [exists] = await admin`select 1 from pg_database where datname = ${template}`;
    if (!exists) {
      await admin.unsafe(`create database "${template}"`);
      await runMigrations(withDatabase(url, template));
    }
    await admin`select pg_advisory_unlock(424242)`;
    const name = `repomind_t_${randomBytes(6).toString("hex")}`;
    await admin.unsafe(`create database "${name}" template "${template}"`);
    return {
      url: withDatabase(url, name),
      drop: async () => {
        const a = postgres(url, { max: 1, onnotice: () => undefined });
        try {
          await a.unsafe(`drop database if exists "${name}" with (force)`);
        } finally {
          await a.end();
        }
      },
    };
  } finally {
    await admin.end();
  }
}

/**
 * Gives the enclosing test file its own migrated database. Call at the top of a `describeDb` block;
 * read `.handle` (and `.url` for extra connections) inside tests.
 */
export function useTestDatabase(): { readonly handle: DbHandle; readonly url: string } {
  const state: { handle?: DbHandle; url?: string; drop?: () => Promise<void> } = {};
  beforeAll(async () => {
    const base = TEST_DATABASE_URL!;
    if (SHARED) {
      await prepareShared(base);
      state.url = base;
    } else {
      const clone = await cloneFromTemplate(base);
      state.url = clone.url;
      state.drop = clone.drop;
    }
    // PGlite-style shared servers multiplex one session: keep to one connection there.
    state.handle = createDb({ url: state.url, mode: "direct", max: SHARED ? 1 : 10, applicationName: "repomind-test" });
  }, 120_000);
  afterAll(async () => {
    await state.handle?.close();
    await state.drop?.();
  }, 60_000);
  return {
    get handle() {
      return state.handle!;
    },
    get url() {
      return state.url!;
    },
  };
}

export const sha = (n: number | string): string => createHash("sha1").update(String(n)).digest("hex");
