/**
 * Session store (RM-1807): `.repomind/live.db` (node:sqlite, ADR-021). Keeps graph snapshots by
 * content hash, agent sessions (each with the graph it started from), every structural update,
 * and flags. Several processes may share it: WAL mode and short transactions.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { serializeGraph, type GraphDiff, type HealthFlag, type RepoGraph } from "@repomind/core";
import { STATE_DIR } from "./watcher";
import { openDatabase, type Database } from "./sqlite";

export interface Session {
  id: string;
  label: string;
  /** Who is driving: "claude-code", "cursor", "human", … */
  agent: string;
  /** ISO 8601. */
  startedAt: string;
  endedAt: string | null;
  /** Hash of the graph when the session started. */
  baseHash: string;
  /** The agent's own id for the session (Claude Code's session_id), when hooks opened it. */
  externalId: string | null;
}

export interface UpdateRecord {
  seq: number;
  at: string;
  hash: string;
  scope: "edits" | "files" | "full";
  ms: number;
  /** Sessions open at the time. */
  sessions: string[];
  diff: GraphDiff;
}

/** A health flag as first raised during a session. Its `id` is the stable finding id. */
export interface Flag extends HealthFlag {
  sessionId: string;
  /** When it was first raised. */
  at: string;
  /** The update that raised it. */
  seq: number;
}

const SCHEMA_VERSION = 3;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS snapshots (
  hash TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  graph BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  agent TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  base_hash TEXT NOT NULL REFERENCES snapshots(hash),
  external_id TEXT
);
CREATE TABLE IF NOT EXISTS updates (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  hash TEXT NOT NULL,
  scope TEXT NOT NULL,
  ms REAL NOT NULL,
  sessions TEXT NOT NULL,
  diff TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS flags (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  flag_id TEXT NOT NULL,
  at TEXT NOT NULL,
  seq INTEGER NOT NULL,
  kind TEXT NOT NULL,
  severity TEXT NOT NULL,
  files TEXT NOT NULL,
  message TEXT NOT NULL,
  fix TEXT NOT NULL,
  notified_at TEXT,
  UNIQUE (session_id, flag_id)
);
`;

/** Columns added after a table first shipped: created on open when missing (v2 → v3). */
const ADDED_COLUMNS: [table: string, column: string, type: string][] = [
  ["sessions", "external_id", "TEXT"],
  ["flags", "notified_at", "TEXT"],
];

/** Content hash of a graph, ignoring when it was made. */
export function graphHash(graph: RepoGraph): string {
  const stable = { ...graph, source: { ...graph.source, analyzedAt: "" } };
  return createHash("sha256").update(serializeGraph(stable)).digest("hex").slice(0, 32);
}

/** Creates `.repomind/` with a .gitignore that keeps it out of git and out of analysis. */
export function ensureStateDir(root: string): string {
  const dir = path.join(root, STATE_DIR);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const ignore = path.join(dir, ".gitignore");
  if (!existsSync(ignore)) writeFileSync(ignore, "# RepoMind live state; safe to delete.\n*\n");
  return dir;
}

export interface StoreOptions {
  now?: () => Date;
  /** Keep at most this many update records. Default 5,000. */
  maxUpdates?: number;
}

export class SessionStore {
  readonly #db: Database;
  readonly #now: () => Date;
  readonly #maxUpdates: number;

  private constructor(db: Database, options: StoreOptions) {
    this.#db = db;
    this.#now = options.now ?? (() => new Date());
    this.#maxUpdates = options.maxUpdates ?? 5000;
  }

  /** Opens (creating if needed) the store of a repository. Pass ":memory:" as root for tests. */
  static open(root: string, options: StoreOptions = {}): SessionStore {
    const file = root === ":memory:" ? ":memory:" : path.join(ensureStateDir(root), "live.db");
    const db = openDatabase(file);
    db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
    db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);");
    const row = db.prepare("SELECT value FROM meta WHERE key = 'schema'").get() as
      { value: string } | undefined;
    const version = row ? Number(row.value) : SCHEMA_VERSION;
    if (version === 1) {
      // v1 had an unused, differently shaped flags table; nothing else changed.
      db.exec("DROP TABLE IF EXISTS flags;");
    } else if (version !== 2 && version !== SCHEMA_VERSION) {
      db.close();
      throw new Error(`${file}: unsupported store version ${row?.value}; delete ${STATE_DIR}/ to reset`);
    }
    db.exec(SCHEMA);
    for (const [table, column, type] of ADDED_COLUMNS) {
      const cols = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[];
      if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    }
    db.exec("CREATE INDEX IF NOT EXISTS sessions_external ON sessions (agent, external_id)");
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', ?)").run(String(SCHEMA_VERSION));
    return new SessionStore(db, options);
  }

  close(): void {
    this.#db.close();
  }

  #at(): string {
    return this.#now().toISOString();
  }

  /** Stores a graph snapshot (once per content) and returns its hash. */
  saveSnapshot(graph: RepoGraph, hash = graphHash(graph)): string {
    this.#db
      .prepare("INSERT OR IGNORE INTO snapshots (hash, created_at, graph) VALUES (?, ?, ?)")
      .run(hash, this.#at(), gzipSync(serializeGraph(graph)));
    return hash;
  }

  /**
   * Drops snapshots that no session starts from and that aren't among the newest `keep` updates
   * (the live map's timeline, RM-1811). Returns how many were dropped.
   */
  pruneSnapshots(keep = 200): number {
    const result = this.#db
      .prepare(
        `DELETE FROM snapshots WHERE hash NOT IN (SELECT base_hash FROM sessions)
           AND hash NOT IN (SELECT hash FROM updates ORDER BY seq DESC LIMIT ?)`,
      )
      .run(keep);
    return Number(result.changes);
  }

  snapshot(hash: string): RepoGraph | null {
    const row = this.#db.prepare("SELECT graph FROM snapshots WHERE hash = ?").get(hash) as
      { graph: Uint8Array } | undefined;
    return row ? (JSON.parse(gunzipSync(row.graph).toString("utf8")) as RepoGraph) : null;
  }

  startSession(graph: RepoGraph, input: { label?: string; agent?: string; externalId?: string } = {}): Session {
    const baseHash = this.saveSnapshot(graph);
    const session: Session = {
      id: randomUUID(),
      label: (input.label ?? "").slice(0, 200),
      agent: (input.agent ?? "unknown").slice(0, 64),
      startedAt: this.#at(),
      endedAt: null,
      baseHash,
      externalId: input.externalId ? input.externalId.slice(0, 200) : null,
    };
    this.#db
      .prepare("INSERT INTO sessions (id, label, agent, started_at, base_hash, external_id) VALUES (?, ?, ?, ?, ?, ?)")
      .run(session.id, session.label, session.agent, session.startedAt, baseHash, session.externalId);
    return session;
  }

  endSession(id: string): Session | null {
    this.#db
      .prepare("UPDATE sessions SET ended_at = ? WHERE id = ? AND ended_at IS NULL")
      .run(this.#at(), id);
    return this.session(id);
  }

  session(id: string): Session | null {
    const row = this.#db.prepare("SELECT * FROM sessions WHERE id = ?").get(id) as SessionRow | undefined;
    return row ? toSession(row) : null;
  }

  /** The newest session an agent opened under its own id (open or not). */
  sessionByExternalId(agent: string, externalId: string): Session | null {
    const row = this.#db
      .prepare("SELECT * FROM sessions WHERE agent = ? AND external_id = ? ORDER BY started_at DESC, rowid DESC LIMIT 1")
      .get(agent.slice(0, 64), externalId.slice(0, 200)) as SessionRow | undefined;
    return row ? toSession(row) : null;
  }

  /** Newest first. */
  sessions(options: { openOnly?: boolean; limit?: number } = {}): Session[] {
    const where = options.openOnly ? "WHERE ended_at IS NULL" : "";
    const rows = this.#db
      .prepare(`SELECT * FROM sessions ${where} ORDER BY started_at DESC, rowid DESC LIMIT ?`)
      .all(options.limit ?? 100) as unknown as SessionRow[];
    return rows.map(toSession);
  }

  recordUpdate(input: Omit<UpdateRecord, "seq" | "at">): UpdateRecord {
    const at = this.#at();
    const result = this.#db
      .prepare("INSERT INTO updates (at, hash, scope, ms, sessions, diff) VALUES (?, ?, ?, ?, ?, ?)")
      .run(at, input.hash, input.scope, input.ms, JSON.stringify(input.sessions), JSON.stringify(input.diff));
    const seq = Number(result.lastInsertRowid);
    if (seq % 100 === 0) this.#db.prepare("DELETE FROM updates WHERE seq <= ?").run(seq - this.#maxUpdates);
    return { ...input, seq, at };
  }

  /** Sequence number of the newest update (0 when none). */
  latestSeq(): number {
    const row = this.#db.prepare("SELECT MAX(seq) AS seq FROM updates").get() as { seq: number | null };
    return row.seq ?? 0;
  }

  /** Updates after `afterSeq`, oldest first. */
  updates(options: { afterSeq?: number; sessionId?: string; limit?: number } = {}): UpdateRecord[] {
    const rows = this.#db
      .prepare("SELECT * FROM updates WHERE seq > ? ORDER BY seq LIMIT ?")
      .all(options.afterSeq ?? 0, options.limit ?? 1000) as unknown as UpdateRow[];
    return rows
      .map(toUpdate)
      .filter((u) => options.sessionId === undefined || u.sessions.includes(options.sessionId));
  }

  /** Records flags raised in a session; returns only those it had not raised before. */
  raiseFlags(sessionId: string, seq: number, flags: HealthFlag[]): Flag[] {
    if (flags.length === 0) return [];
    const at = this.#at();
    const insert = this.#db.prepare(
      "INSERT OR IGNORE INTO flags (session_id, flag_id, at, seq, kind, severity, files, message, fix) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    );
    const raised: Flag[] = [];
    this.#db.exec("BEGIN");
    try {
      for (const f of flags) {
        const r = insert.run(sessionId, f.id, at, seq, f.kind, f.severity, JSON.stringify(f.files), f.message, f.fix);
        if (Number(r.changes) > 0) raised.push({ ...f, sessionId, at, seq });
      }
      this.#db.exec("COMMIT");
    } catch (error) {
      this.#db.exec("ROLLBACK");
      throw error;
    }
    return raised;
  }

  /** Marks flags as told to the agent; returns the ids that had not been told before. */
  markNotified(sessionId: string, flagIds: readonly string[]): string[] {
    const update = this.#db.prepare(
      "UPDATE flags SET notified_at = ? WHERE session_id = ? AND flag_id = ? AND notified_at IS NULL",
    );
    const at = this.#at();
    return flagIds.filter((id) => Number(update.run(at, sessionId, id).changes) > 0);
  }

  /** Flags ever raised, newest first. Some may since have been fixed: see `LiveHost.currentFlags`. */
  flags(options: { sessionId?: string; limit?: number } = {}): Flag[] {
    const rows = (options.sessionId === undefined
      ? this.#db.prepare("SELECT * FROM flags ORDER BY n DESC LIMIT ?").all(options.limit ?? 500)
      : this.#db
          .prepare("SELECT * FROM flags WHERE session_id = ? ORDER BY n DESC LIMIT ?")
          .all(options.sessionId, options.limit ?? 500)) as unknown as FlagRow[];
    return rows.map((r) => ({
      id: r.flag_id,
      kind: r.kind as Flag["kind"],
      severity: r.severity as Flag["severity"],
      files: JSON.parse(r.files) as string[],
      message: r.message,
      fix: r.fix,
      sessionId: r.session_id,
      at: r.at,
      seq: r.seq,
    }));
  }
}

interface SessionRow {
  id: string;
  label: string;
  agent: string;
  started_at: string;
  ended_at: string | null;
  base_hash: string;
  external_id: string | null;
}
interface UpdateRow {
  seq: number;
  at: string;
  hash: string;
  scope: UpdateRecord["scope"];
  ms: number;
  sessions: string;
  diff: string;
}
interface FlagRow {
  session_id: string;
  flag_id: string;
  at: string;
  seq: number;
  kind: string;
  severity: string;
  files: string;
  message: string;
  fix: string;
}

const toSession = (r: SessionRow): Session => ({
  id: r.id,
  label: r.label,
  agent: r.agent,
  startedAt: r.started_at,
  endedAt: r.ended_at,
  baseHash: r.base_hash,
  externalId: r.external_id ?? null,
});

const toUpdate = (r: UpdateRow): UpdateRecord => ({
  seq: r.seq,
  at: r.at,
  hash: r.hash,
  scope: r.scope,
  ms: r.ms,
  sessions: JSON.parse(r.sessions) as string[],
  diff: JSON.parse(r.diff) as GraphDiff,
});
