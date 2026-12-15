import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { analyze, emptyGraphDiff } from "@repomind/core";
import { afterEach, describe, expect, it } from "vitest";
import { openDatabase } from "../src/sqlite";
import { graphHash, SessionStore } from "../src/store";
import { FIXED_NOW, makeRepo } from "./helpers";

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

async function graphOf(root: string, now = FIXED_NOW) {
  return (await analyze({ root, concurrency: 1, now })).graph;
}

describe("SessionStore", () => {
  it("creates .repomind/ with a .gitignore and persists across opens", async () => {
    const { root, cleanup } = makeRepo();
    cleanups.push(cleanup);
    const graph = await graphOf(root);
    const store = SessionStore.open(root, { now: FIXED_NOW });
    const s = store.startSession(graph, { label: "add login", agent: "claude-code" });
    store.close();
    expect(readFileSync(path.join(root, ".repomind/.gitignore"), "utf8")).toContain("*");
    expect(existsSync(path.join(root, ".repomind/live.db"))).toBe(true);

    const again = SessionStore.open(root);
    expect(again.session(s.id)).toEqual({
      id: s.id,
      label: "add login",
      agent: "claude-code",
      externalId: null,
      startedAt: "2026-12-07T10:00:00.000Z",
      endedAt: null,
      baseHash: graphHash(graph),
    });
    expect(again.snapshot(s.baseHash)).toEqual(graph);
    again.close();
  });

  it("hashes graphs by content, not by when they were made", async () => {
    const { root, cleanup } = makeRepo();
    cleanups.push(cleanup);
    const a = await graphOf(root, () => new Date("2026-01-01T00:00:00Z"));
    const b = await graphOf(root, () => new Date("2026-06-01T00:00:00Z"));
    expect(graphHash(a)).toBe(graphHash(b));
    const store = SessionStore.open(":memory:");
    expect(store.saveSnapshot(a)).toBe(store.saveSnapshot(b));
    store.close();
  });

  it("tracks sessions, updates in order, and flags", async () => {
    const { root, cleanup } = makeRepo();
    cleanups.push(cleanup);
    const graph = await graphOf(root);
    const store = SessionStore.open(":memory:", { now: FIXED_NOW });
    const s1 = store.startSession(graph, { agent: "cursor" });
    const s2 = store.startSession(graph);
    expect(store.sessions({ openOnly: true }).map((s) => s.id)).toEqual([s2.id, s1.id]);
    store.endSession(s1.id);
    expect(store.sessions({ openOnly: true }).map((s) => s.id)).toEqual([s2.id]);
    expect(store.session(s1.id)!.endedAt).toBe("2026-12-07T10:00:00.000Z");

    const diff = emptyGraphDiff();
    const u1 = store.recordUpdate({ hash: "h1", scope: "edits", ms: 3, sessions: [s2.id], diff });
    const u2 = store.recordUpdate({ hash: "h2", scope: "files", ms: 5, sessions: [], diff });
    expect(u2.seq).toBe(u1.seq + 1);
    expect(store.latestSeq()).toBe(u2.seq);
    expect(store.updates().map((u) => u.hash)).toEqual(["h1", "h2"]);
    expect(store.updates({ afterSeq: u1.seq }).map((u) => u.hash)).toEqual(["h2"]);
    expect(store.updates({ sessionId: s2.id }).map((u) => u.hash)).toEqual(["h1"]);

    const flag = {
      id: "cycle-introduced:0000beef",
      kind: "cycle-introduced" as const,
      severity: "error" as const,
      files: ["src/a.ts", "src/b.ts"],
      message: "new cycle",
      fix: "break it",
    };
    expect(store.raiseFlags(s2.id, u1.seq, [flag])).toEqual([
      { ...flag, sessionId: s2.id, seq: u1.seq, at: "2026-12-07T10:00:00.000Z" },
    ]);
    // Raised once per session: a repeat is ignored, another session gets its own.
    expect(store.raiseFlags(s2.id, u2.seq, [flag])).toEqual([]);
    expect(store.raiseFlags(s1.id, u2.seq, [flag])).toHaveLength(1);
    expect(store.flags({ sessionId: s2.id })).toEqual([expect.objectContaining({ ...flag, seq: u1.seq })]);
    expect(store.flags()).toHaveLength(2);
    store.close();
  });

  it("upgrades a version 1 store in place", async () => {
    const { root, cleanup } = makeRepo();
    cleanups.push(cleanup);
    const graph = await graphOf(root);
    const store = SessionStore.open(root);
    const s = store.startSession(graph);
    store.close();
    // Turn it back into v1: the old flags table and version.
    const db = openDatabase(path.join(root, ".repomind/live.db"));
    db.exec(
      "DROP TABLE flags; CREATE TABLE flags (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, at TEXT NOT NULL, kind TEXT NOT NULL, path TEXT, message TEXT NOT NULL, data TEXT NOT NULL); UPDATE meta SET value = '1' WHERE key = 'schema';",
    );
    db.close();
    const again = SessionStore.open(root);
    expect(again.session(s.id)?.id).toBe(s.id);
    expect(again.raiseFlags(s.id, 1, [
      { id: "orphan:1", kind: "orphan", severity: "info", files: ["x"], message: "m", fix: "f" },
    ])).toHaveLength(1);
    again.close();
  });

  it("upgrades a version 2 store: adds the hook columns (RM-1809)", async () => {
    const { root, cleanup } = makeRepo();
    cleanups.push(cleanup);
    const graph = await graphOf(root);
    const store = SessionStore.open(root);
    const s = store.startSession(graph, { agent: "claude-code" });
    store.close();
    const db = openDatabase(path.join(root, ".repomind/live.db"));
    db.exec(
      "DROP INDEX IF EXISTS sessions_external; ALTER TABLE sessions DROP COLUMN external_id; ALTER TABLE flags DROP COLUMN notified_at; UPDATE meta SET value = '2' WHERE key = 'schema';",
    );
    db.close();
    const again = SessionStore.open(root);
    expect(again.session(s.id)).toMatchObject({ id: s.id, externalId: null });
    const t = again.startSession(graph, { agent: "claude-code", externalId: "abc" });
    expect(again.sessionByExternalId("claude-code", "abc")?.id).toBe(t.id);
    again.close();
  });

  it("finds hook sessions by the agent's id and notifies each flag once", async () => {
    const { root, cleanup } = makeRepo();
    cleanups.push(cleanup);
    const graph = await graphOf(root);
    const store = SessionStore.open(root);
    const a = store.startSession(graph, { agent: "claude-code", externalId: "s-1" });
    store.startSession(graph, { agent: "cursor", externalId: "s-1" });
    expect(store.sessionByExternalId("claude-code", "s-1")?.id).toBe(a.id);
    expect(store.sessionByExternalId("claude-code", "s-2")).toBeNull();
    const flag = (id: string) => ({ id, kind: "orphan" as const, severity: "info" as const, files: ["x"], message: "m", fix: "f" });
    store.raiseFlags(a.id, 1, [flag("orphan:x"), flag("orphan:y")]);
    expect(store.markNotified(a.id, ["orphan:x"])).toEqual(["orphan:x"]);
    expect(store.markNotified(a.id, ["orphan:x", "orphan:y", "unknown"])).toEqual(["orphan:y"]);
    expect(store.markNotified(a.id, ["orphan:x", "orphan:y"])).toEqual([]);
    store.close();
  });

  it("trims old updates", () => {
    const store = SessionStore.open(":memory:", { maxUpdates: 150 });
    for (let i = 0; i < 400; i++)
      store.recordUpdate({ hash: `h${i}`, scope: "edits", ms: 1, sessions: [], diff: emptyGraphDiff() });
    const kept = store.updates({ limit: 1000 });
    expect(kept.length).toBeLessThanOrEqual(250);
    expect(kept.at(-1)!.hash).toBe("h399");
    store.close();
  });
});
