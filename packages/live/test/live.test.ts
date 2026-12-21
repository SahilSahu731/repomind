import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { request } from "node:http";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { INFERRED_AGENT, LiveHost, type HookResult } from "../src/host";
import { repoPath, startServer, type LiveServer } from "../src/server";
import type { Flag, UpdateRecord } from "../src/store";
import { BASE, makeRepo, until, write } from "./helpers";

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function start(watch = true) {
  const { root, cleanup } = makeRepo();
  cleanups.push(cleanup);
  const host = await LiveHost.start({ root, watch, debounceMs: 80 });
  cleanups.push(() => host.close());
  const server = await startServer(host, { heartbeatSeconds: 1 });
  cleanups.push(() => server.close());
  return { root, host, server };
}

/** Reads SSE `update` events from the server into an array as they arrive. */
async function subscribe(server: LiveServer, after?: number) {
  const controller = new AbortController();
  cleanups.push(() => controller.abort());
  const query = after === undefined ? "" : `&after=${after}`;
  const res = await fetch(`${server.url}/api/events?token=${server.token}${query}`, {
    signal: controller.signal,
  });
  expect(res.status).toBe(200);
  const events = Object.assign([] as UpdateRecord[], { flags: [] as Flag[] });
  let ready = false;
  void (async () => {
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for await (const chunk of res.body! as unknown as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(chunk as Uint8Array, { stream: true });
        let end: number;
        while ((end = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const type = /^event: (.*)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (type === "ready") ready = true;
          if (type === "update" && data) events.push(JSON.parse(data) as UpdateRecord);
          if (type === "flag" && data) events.flags.push(JSON.parse(data) as Flag);
        }
      }
    } catch {
      // aborted
    }
  })();
  await until(() => ready);
  return events;
}

const api = (server: LiveServer, p: string, init: RequestInit = {}) =>
  fetch(`${server.url}${p}`, {
    ...init,
    headers: { authorization: `Bearer ${server.token}`, ...(init.headers as Record<string, string>) },
  });

/** A raw request, so tests can send any Host or Origin header. */
function raw(server: LiveServer, p: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port: server.port, path: p, headers }, (res) => {
      res.resume();
      resolve(res.statusCode!);
    });
    req.on("error", reject);
    req.end();
  });
}

describe("live host + server (RM-1807)", () => {
  it("streams the right patches, in order, as files are edited", async () => {
    const { root, host, server } = await start();
    const events = await subscribe(server);

    write(root, "src/c.ts", 'import { a } from "./a";\nexport const c = a;\n');
    await until(() => events.length >= 1);
    write(root, "src/lib/b.ts", 'import "./missing";\nexport const b = 1;\n');
    await until(() => events.length >= 2);
    rmSync(path.join(root, "src/c.ts"));
    await until(() => events.length >= 3);
    appendFileSync(path.join(root, "src/a.ts"), "// comment only changes bytes\n");
    await until(() => events.length >= 4);

    expect(events.map((e) => e.seq)).toEqual([1, 2, 3, 4]);
    expect(events[0]!.diff.files.added.map((f) => f.path)).toEqual(["src/c.ts"]);
    expect(events[0]!.diff.edges.added).toEqual([
      expect.objectContaining({ from: "src/c.ts", to: "src/a.ts" }),
    ]);
    expect(events[1]!.diff.unresolved.added).toEqual([
      { path: "src/lib/b.ts", specifier: "./missing", code: "UNRESOLVED_RELATIVE" },
    ]);
    expect(events[2]!.diff.files.removed.map((f) => f.path)).toEqual(["src/c.ts"]);
    expect(events[3]!.diff.files.changed.map((c) => c.path)).toEqual(["src/a.ts"]);
    expect(events.at(-1)!.hash).toBe(host.hash);

    // A late subscriber replays from where it left off, then continues live.
    const late = await subscribe(server, 2);
    expect(late.map((e) => e.seq)).toEqual([3, 4]);
    write(root, "src/d.ts", "export const d = 1;\n");
    await until(() => late.length >= 3 && events.length >= 5);
    expect(late.at(-1)).toEqual(events.at(-1));
  });

  it("does not report saves that change nothing structural", async () => {
    const { root, host } = await start(false);
    const seen: UpdateRecord[] = [];
    host.on("update", (u) => seen.push(u));
    expect(await host.update(["src/a.ts"])).toBeNull();
    write(root, "src/extra.ts", "export const e = 1;\n");
    await host.update(["src/extra.ts"]);
    expect(seen).toHaveLength(1); // a new file is a structural change
    expect(await host.update(["src/extra.ts"])).toBeNull();
  });

  it("reports a session's changes since it started", async () => {
    const { root, host, server } = await start(false);
    const created = await api(server, "/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ label: "refactor", agent: "claude-code" }),
    });
    expect(created.status).toBe(201);
    const session = (await created.json()) as { id: string };

    write(root, "src/x.ts", 'import "./a";\n');
    write(root, "src/a.ts", 'import { b } from "./lib/b";\nimport "./x";\nexport const a = b;\n');
    await host.update(["src/x.ts", "src/a.ts"]);

    const report = (await (await api(server, `/api/sessions/${session.id}`)).json()) as { text: string };
    expect(report.text).toContain("New cycles (1):");
    expect(report.text).toContain("src/x.ts");
    const ended = await api(server, `/api/sessions/${session.id}/end`, { method: "POST" });
    expect(((await ended.json()) as { endedAt: string | null }).endedAt).not.toBeNull();
  });

  it("raises health flags once each as a session's change happens, and drops fixed ones", async () => {
    const { root, host, server } = await start(false);
    const session = host.startSession({ agent: "test" });
    const raised: Flag[] = [];
    host.on("flag", (f) => raised.push(f));
    const streamed = await subscribe(server);

    write(root, "src/x.ts", 'import "./a";\nexport const x = 1;\n');
    write(root, "src/a.ts", 'import { b } from "./lib/b";\nimport "./x";\nexport const a = b;\n');
    await host.update(["src/x.ts", "src/a.ts"]);
    expect(raised.map((f) => f.kind)).toEqual(["cycle-introduced"]);
    expect(raised[0]!.files).toEqual(expect.arrayContaining(["src/a.ts", "src/x.ts"]));
    expect(raised[0]!.fix).toMatch(/\S/);

    // Another change: the open cycle is not raised again; the new unused file is.
    write(root, "src/unused.ts", "export const u = 1;\n");
    await host.update(["src/unused.ts"]);
    expect(raised.map((f) => f.kind)).toEqual(["cycle-introduced", "orphan"]);
    expect(host.currentFlags(session.id)!.map((f) => f.kind)).toEqual(["cycle-introduced", "orphan"]);

    // Fixing the cycle drops it from the current flags but keeps it in the history.
    write(root, "src/x.ts", "export const x = 1;\n");
    await host.update(["src/x.ts"]);
    expect(host.currentFlags(session.id)!.map((f) => f.kind)).toEqual(["orphan"]);
    const body = (await (await api(server, `/api/flags?session=${session.id}`)).json()) as {
      current: Flag[];
      raised: Flag[];
    };
    expect(body.current.map((f) => f.kind)).toEqual(["orphan"]);
    expect(body.raised.map((f) => f.kind).sort()).toEqual(["cycle-introduced", "orphan"]);
    expect((await api(server, "/api/flags?session=nope")).status).toBe(404);
    const report = (await (await api(server, `/api/sessions/${session.id}`)).json()) as { text: string };
    expect(report.text).toContain("[info] src/unused.ts is new and nothing imports it.");
    await until(() => streamed.length === 3);
    expect(streamed.flags.map((f) => f.kind)).toEqual(["cycle-introduced", "orphan"]);

    // Ended sessions raise nothing more.
    host.endSession(session.id);
    write(root, "src/unused2.ts", "export const u = 2;\n");
    await host.update(["src/unused2.ts"]);
    expect(raised).toHaveLength(2);
  });

  it("serves the graph, overview and file details", async () => {
    const { server } = await start(false);
    const graph = (await (await api(server, "/api/graph")).json()) as { files: unknown[] };
    expect(graph.files.length).toBe(3);
    expect(await (await api(server, "/api/overview?budget=300")).text()).toContain("# repomind-live-");
    const file = (await (await api(server, "/api/file?path=src/a.ts")).json()) as Record<string, unknown>;
    expect(file).toMatchObject({ imports: ["src/lib/b.ts"], importedBy: ["src/index.ts"] });
  });

  it("writes a private discovery file and removes it on close", async () => {
    const { root, server } = await start(false);
    const file = path.join(root, ".repomind/live.json");
    const info = JSON.parse(readFileSync(file, "utf8")) as { port: number; token: string };
    expect(info).toMatchObject({ port: server.port, token: server.token });
    expect(statSync(file).mode & 0o077).toBe(0);
    await server.close();
    expect(existsSync(file)).toBe(false);
  });
});

describe("agent hooks (RM-1809)", () => {
  const CYCLE_X = 'import "./a";\nexport const x = 1;\n';
  const CYCLE_A = 'import { b } from "./lib/b";\nimport "./x";\nexport const a = b;\n';

  it("opens a session per agent session, reports a new problem once, and asks once before stopping", async () => {
    const { root, host } = await start(false);
    const hook = (event: "session-start" | "post-edit" | "stop" | "session-end", extra = {}) =>
      host.hook({ event, agent: "claude-code", externalId: "cc-1", ...extra });

    const started = await hook("session-start");
    expect(started.session).toMatchObject({ agent: "claude-code", externalId: "cc-1", endedAt: null });
    expect((await hook("session-start")).session!.id).toBe(started.session!.id);

    // A harmless edit: nothing to say.
    write(root, "src/lib/b.ts", "export const b = 2;\n");
    expect(await hook("post-edit", { paths: [path.join(root, "src/lib/b.ts")] })).toMatchObject({ message: null, block: false });

    // An edit that closes a cycle comes back as an instruction, once.
    write(root, "src/x.ts", CYCLE_X);
    write(root, "src/a.ts", CYCLE_A);
    const edited = await hook("post-edit", { paths: [path.join(root, "src/x.ts"), "src/a.ts"] });
    expect(edited.flags.map((f) => f.kind)).toEqual(["cycle-introduced"]);
    expect(edited.message).toMatch(/^RepoMind: your last edit introduced/);
    expect(edited.message).toContain("1. [error]");
    expect(edited.message).toContain("Fix:");
    expect(edited.block).toBe(false);
    expect((await hook("post-edit", { paths: ["src/a.ts"] })).message).toBeNull();

    // A new unused file is a note: it never interrupts an edit.
    write(root, "src/unused.ts", "export const u = 1;\n");
    expect((await hook("post-edit", { paths: ["src/unused.ts"] })).message).toBeNull();

    // Stopping with the cycle still there: blocked once, then let through.
    const stop = await hook("stop");
    expect(stop.block).toBe(true);
    expect(stop.message).toContain("before you finish");
    expect(stop.flags.map((f) => f.kind)).toEqual(["cycle-introduced"]);
    expect((await hook("stop", { stopActive: true })).block).toBe(false);

    // Fixed: stop goes through.
    write(root, "src/x.ts", "export const x = 1;\n");
    await hook("post-edit", { paths: ["src/x.ts"] });
    expect(await hook("stop")).toMatchObject({ block: false, message: null });

    const ended = await hook("session-end");
    expect(ended.session!.endedAt).not.toBeNull();
    expect(host.store.sessionByExternalId("claude-code", "cc-1")!.endedAt).not.toBeNull();
    // A later hook for the same agent session opens a fresh one.
    const reopened = await hook("post-edit");
    expect(reopened.session!.id).not.toBe(started.session!.id);
  });

  it("opens a session for hooks that arrive without a start, and ignores paths outside the repo", async () => {
    const { host } = await start(false);
    const r = await host.hook({ event: "post-edit", agent: "cursor", paths: ["/etc/passwd", "../x.ts"] });
    expect(r.session).toMatchObject({ agent: "cursor", externalId: "cursor:default", label: "opened by a hook" });
    expect(r.message).toBeNull();
    expect((await host.hook({ event: "session-end", agent: "nobody" })).session).toBeNull();
  });

  it("infers sessions from idle gaps when no hooks are installed", async () => {
    const { root, cleanup } = makeRepo();
    cleanups.push(cleanup);
    const host = await LiveHost.start({ root, watch: false, inferSessionsIdleMs: 150 });
    cleanups.push(() => host.close());
    const sessions = () => host.store.sessions();

    write(root, "src/lib/b.ts", "export const b = 2;\n");
    await host.update(["src/lib/b.ts"]); // not structural: no session
    expect(sessions()).toHaveLength(0);

    write(root, "src/x.ts", CYCLE_X);
    write(root, "src/a.ts", CYCLE_A);
    await host.update(["src/x.ts", "src/a.ts"]);
    expect(sessions()).toHaveLength(1);
    const first = sessions()[0]!;
    expect(first).toMatchObject({ agent: INFERRED_AGENT, endedAt: null });
    // The session's base is the graph before its first change, so the cycle counts as its own.
    expect(host.currentFlags(first.id)!.map((f) => f.kind)).toEqual(["cycle-introduced"]);

    await until(() => host.store.session(first.id)!.endedAt !== null, 3000);
    write(root, "src/x.ts", "export const x = 1;\n");
    await host.update(["src/x.ts"]);
    const all = sessions();
    expect(all).toHaveLength(2);
    expect(all[0]!.id).not.toBe(first.id);
    expect(all[0]!.endedAt).toBeNull();
  });

  it("serves hooks on /api/hooks and validates them", async () => {
    const { server } = await start(false);
    const post = (body: unknown) =>
      api(server, "/api/hooks", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const ok = await post({ event: "session-start", agent: "claude-code", externalId: "x" });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as HookResult).session!.externalId).toBe("x");
    expect((await post({ event: "nope" })).status).toBe(400);
    expect((await post({ event: "post-edit", paths: "src/a.ts" })).status).toBe(400);
    expect((await post({ event: "post-edit", paths: Array(201).fill("a") })).status).toBe(400);
    expect((await post({ event: "stop", agent: 5 })).status).toBe(400);
    expect((await fetch(`${server.url}/api/hooks`, { method: "POST", body: "{}" })).status).toBe(401);
  });
});

describe("near-duplicate functions (RM-1805)", () => {
  const helper = (name: string, v: string) => `
export function ${name}(${v}: number): string {
  if (${v} < 0) throw new RangeError("negative");
  const total = Math.floor(${v} / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes === 0) return \`\${seconds}s\`;
  const parts = [\`\${minutes}m\`];
  if (seconds > 0) parts.push(\`\${seconds}s\`);
  return parts.join(" ");
}
`;

  it("flags a function a session copies, once, and keeps old copies quiet", async () => {
    const { root, cleanup } = makeRepo({
      ...BASE,
      "src/index.ts": 'import { a } from "./a";\nimport "./time";\nimport "./old";\nexport const x = a;\n',
      "src/time.ts": helper("formatDuration", "ms"),
      "src/old.ts": helper("legacyDuration", "t"),
    });
    cleanups.push(cleanup);
    const host = await LiveHost.start({ root, watch: false, persist: false });
    cleanups.push(() => host.close());
    await host.functionsReady();
    // The existing pair is found, but it isn't this session's doing.
    expect(host.duplicates()).toHaveLength(1);
    const session = host.startSession({ agent: "claude-code" });
    expect(host.currentFlags(session.id)).toEqual([]);

    write(root, "src/ui/elapsed.ts", helper("prettyElapsed", "elapsed"));
    write(root, "src/index.ts", 'import { a } from "./a";\nimport "./time";\nimport "./old";\nimport "./ui/elapsed";\nexport const x = a;\n');
    const raised: Flag[] = [];
    host.on("flag", (f) => raised.push(f));
    await host.update(["src/ui/elapsed.ts", "src/index.ts"]);
    const dup = host.currentFlags(session.id)!.filter((f) => f.kind === "duplicate-function");
    expect(dup).toHaveLength(1);
    expect(dup[0]!.files[0]).toBe("src/ui/elapsed.ts");
    expect(dup[0]!.message).toContain("prettyElapsed() in src/ui/elapsed.ts");
    expect(raised.filter((f) => f.kind === "duplicate-function")).toHaveLength(1);

    // An edit that makes it different clears the flag.
    write(root, "src/ui/elapsed.ts", "export function prettyElapsed(e: number) { return `${e}ms`; }\n");
    await host.update(["src/ui/elapsed.ts"]);
    expect(host.currentFlags(session.id)!.filter((f) => f.kind === "duplicate-function")).toEqual([]);
  });
});

describe("source view (RM-1302, 07 T20)", () => {
  it("serves listed files with the token, and nothing else", async () => {
    const outside = mkdtempSync(path.join(tmpdir(), "repomind-outside-"));
    cleanups.push(() => rmSync(outside, { recursive: true, force: true }));
    writeFileSync(path.join(outside, "secret.ts"), "export const secret = 1;\n");
    const { root, host, server } = await start(false);
    write(root, ".env", "KEY=1\n");
    write(root, ".env.ts", "export const key = 1;\n");
    write(root, "src/leak.ts", "export const placeholder = 1;\n");
    await host.rebuild();
    const source = (p: string) => api(server, `/api/source?path=${encodeURIComponent(p)}`);

    const ok = await source("src/a.ts");
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toContain("text/plain");
    expect(await ok.text()).toBe(BASE["src/a.ts"]);

    expect((await fetch(`${server.url}/api/source?path=src/a.ts`)).status).toBe(401);
    expect((await source("../../etc/passwd")).status).toBe(400);
    expect((await source("/etc/passwd")).status).toBe(400);
    expect((await source(".env")).status).toBe(404);
    expect((await source(".env.ts")).status).toBe(404);
    expect((await source(".git/config")).status).toBe(404);
    // A listed file swapped for a link that leads outside the repository.
    rmSync(path.join(root, "src/leak.ts"));
    symlinkSync(path.join(outside, "secret.ts"), path.join(root, "src/leak.ts"));
    expect((await source("src/leak.ts")).status).toBe(400);
    rmSync(path.join(root, "src/leak.ts"));
    expect((await source("src/leak.ts")).status).toBe(404);

    const status = (await (await api(server, "/api/status")).json()) as { root: string; editor: string };
    expect(status).toMatchObject({ root, editor: "vscode" });
  });
});

describe("live map (RM-1811)", () => {
  it("keeps a snapshot per session update and serves the timeline", async () => {
    const { root, host, server } = await start(false);
    const created = await api(server, "/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ label: "timeline", agent: "claude-code" }),
    });
    const session = (await created.json()) as { id: string; baseHash: string };
    write(root, "src/x.ts", 'import "./a";\n');
    await host.update(["src/x.ts"]);
    write(root, "src/y.ts", 'import "./x";\n');
    await host.update(["src/y.ts"]);

    const updates = (await (await api(server, `/api/updates?session=${session.id}`)).json()) as UpdateRecord[];
    expect(updates.map((u) => u.diff.files.added.map((f) => f.path))).toEqual([["src/x.ts"], ["src/y.ts"]]);
    for (const hash of [session.baseHash, ...updates.map((u) => u.hash)]) {
      const res = await api(server, `/api/snapshots/${hash}`);
      expect(res.status).toBe(200);
    }
    const first = (await (await api(server, `/api/snapshots/${updates[0]!.hash}`)).json()) as { files: Array<{ path: string }> };
    expect(first.files.map((f) => f.path)).toContain("src/x.ts");
    expect(first.files.map((f) => f.path)).not.toContain("src/y.ts");
    expect((await api(server, `/api/snapshots/${"0".repeat(32)}`)).status).toBe(404);
    expect((await api(server, "/api/updates?limit=0")).status).toBe(400);
    expect((await fetch(`${server.url}/api/updates`)).status).toBe(401);

    // Pruning keeps session bases and the newest updates' snapshots.
    expect(host.store.pruneSnapshots(1)).toBe(1);
    expect((await api(server, `/api/snapshots/${session.baseHash}`)).status).toBe(200);
    expect((await api(server, `/api/snapshots/${updates[1]!.hash}`)).status).toBe(200);
    expect((await api(server, `/api/snapshots/${updates[0]!.hash}`)).status).toBe(404);
  });

  it("serves the app's static files without the token, and nothing outside them", async () => {
    const { root, cleanup } = makeRepo();
    cleanups.push(cleanup);
    const host = await LiveHost.start({ root, watch: false });
    cleanups.push(() => host.close());
    const appDir = mkdtempSync(path.join(tmpdir(), "rm-app-"));
    cleanups.push(() => rmSync(appDir, { recursive: true, force: true }));
    mkdirSync(path.join(appDir, "assets"));
    writeFileSync(path.join(appDir, "index.html"), "<!doctype html><title>map</title>");
    writeFileSync(path.join(appDir, "assets", "app.js"), "console.log(1)");
    writeFileSync(path.join(appDir, "notes.txt"), "no");
    const server = await startServer(host, { appDir, writeDiscoveryFile: false });
    cleanups.push(() => server.close());

    const page = await fetch(`${server.url}/`);
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toContain("text/html");
    expect(page.headers.get("content-security-policy")).toContain("default-src 'self'");
    expect(await page.text()).toContain("<title>map</title>");
    expect((await fetch(`${server.url}/assets/app.js`)).headers.get("content-type")).toContain("text/javascript");
    for (const p of ["/notes.txt", "/assets/nope.js", "/..%2F..%2Fetc%2Fpasswd", "/%E0%A4%A", "/assets/..%2F..%2Fpackage.json"])
      expect((await fetch(`${server.url}${p}`)).status, p).toBe(404);
    // Data still needs the token.
    expect((await fetch(`${server.url}/api/graph`)).status).toBe(401);
  });
});

describe("server security (07 T20)", () => {
  it("requires the token", async () => {
    const { server } = await start(false);
    expect((await fetch(`${server.url}/api/health`)).status).toBe(200);
    expect((await fetch(`${server.url}/api/graph`)).status).toBe(401);
    expect((await fetch(`${server.url}/api/graph?token=wrong`)).status).toBe(401);
    expect((await fetch(`${server.url}/api/graph`, { headers: { authorization: "Bearer x" } })).status).toBe(
      401,
    );
    expect((await api(server, "/api/graph")).status).toBe(200);
  });

  it("rejects foreign Host and Origin headers (DNS rebinding, cross-site pages)", async () => {
    const { server } = await start(false);
    const auth = { authorization: `Bearer ${server.token}` };
    expect(await raw(server, "/api/status", { ...auth, host: `127.0.0.1:${server.port}` })).toBe(200);
    expect(await raw(server, "/api/status", { ...auth, host: `localhost:${server.port}` })).toBe(200);
    expect(await raw(server, "/api/status", { ...auth, host: `evil.example:${server.port}` })).toBe(403);
    expect(await raw(server, "/api/status", { ...auth, host: "127.0.0.1:1" })).toBe(403);
    expect(
      await raw(server, "/api/status", {
        ...auth,
        host: `127.0.0.1:${server.port}`,
        origin: "https://evil.example",
      }),
    ).toBe(403);
    expect(
      await raw(server, "/api/status", {
        ...auth,
        host: `127.0.0.1:${server.port}`,
        origin: `http://127.0.0.1:${server.port}`,
      }),
    ).toBe(200);
  });

  it("refuses path traversal", async () => {
    const { root, server } = await start(false);
    for (const p of ["../etc/passwd", "/etc/passwd", "src/../../x", "..%2F..%2Fetc%2Fpasswd", "", "%00"]) {
      const res = await api(server, `/api/file?path=${p}`);
      expect(res.status, p).toBe(400);
    }
    expect(
      (await api(server, `/api/file?path=${encodeURIComponent(path.join(root, "src/a.ts"))}`)).status,
    ).toBe(200);
    expect((await api(server, "/api/file?path=src/nope.ts")).status).toBe(404);
    expect(() => repoPath(root, "src/../src/a.ts")).not.toThrow();
    expect(repoPath(root, "./src//a.ts")).toBe("src/a.ts");
  });

  it("validates request bodies", async () => {
    const { server } = await start(false);
    const post = (body: string, type = "application/json") =>
      api(server, "/api/sessions", { method: "POST", headers: { "content-type": type }, body });
    expect((await post("[]")).status).toBe(400);
    expect((await post("{")).status).toBe(400);
    expect((await post('{"label": 5}')).status).toBe(400);
    expect((await post("{}", "text/plain")).status).toBe(415);
    expect((await post(JSON.stringify({ label: "x".repeat(70_000) }))).status).toBe(413);
  });

  it("listens on loopback only", async () => {
    const { host, server } = await start(false);
    await expect(
      startServer(host, { host: "0.0.0.0" as "127.0.0.1", writeDiscoveryFile: false }),
    ).rejects.toThrow(/loopback/);
    const lan = Object.values(networkInterfaces())
      .flat()
      .find((i) => i && i.family === "IPv4" && !i.internal)?.address;
    if (lan) {
      await expect(fetch(`http://${lan}:${server.port}/api/health`)).rejects.toThrow();
    }
  });
});
