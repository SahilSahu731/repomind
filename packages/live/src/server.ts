/**
 * Localhost HTTP + SSE server (RM-1807, 07 T20). Every face (CLI, MCP, live map) talks to the live
 * host through it. Defenses, in order:
 * - binds to a loopback address only, and drops connections from anywhere else;
 * - the Host header must name the loopback address (stops DNS rebinding);
 * - a browser Origin, if sent, must be this server (stops other pages from calling it);
 * - every /api route except /api/health needs the per-run token (header or `?token=`); the live
 *   map's static files (no repository data) are served without it;
 * - paths in requests are normalized and must stay inside the repository; answers come from the
 *   graph, except /api/source, which reads only files the graph lists (never `.env` files or
 *   links that lead outside the repository).
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { formatGraphDiff, formatHealthFlags, serializeGraph } from "@repomind/core";
import type { HookInput, LiveHost } from "./host";
import { ensureStateDir, type Flag, type UpdateRecord } from "./store";

export interface ServerOptions {
  /** Loopback address to bind. Default 127.0.0.1. */
  host?: "127.0.0.1" | "::1";
  /** Default 0 (any free port). */
  port?: number;
  /** Write `.repomind/live.json` (port and token) so local clients can find the server. Default true. */
  writeDiscoveryFile?: boolean;
  /** Seconds between SSE keep-alive comments. Default 15. */
  heartbeatSeconds?: number;
  /** The live map's built files (`index.html` and `assets/`), served at `/` (RM-1811). */
  appDir?: string;
  /** Editor whose links "Open file" uses in the map. Default "vscode". */
  editor?: Editor;
}

/** Editors that open `<name>://file/<path>` links. */
export const EDITORS = ["vscode", "cursor", "windsurf", "zed"] as const;
export type Editor = (typeof EDITORS)[number];

export interface LiveServer {
  readonly url: string;
  readonly port: number;
  readonly token: string;
  close(): Promise<void>;
}

/** What `.repomind/live.json` holds. */
export interface DiscoveryInfo {
  pid: number;
  url: string;
  port: number;
  token: string;
  root: string;
}

const MAX_BODY_BYTES = 64 * 1024;
/** Larger files are not shown in the map's source view. */
const MAX_SOURCE_BYTES = 1024 * 1024;
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * A repo-relative path from user input, or an error. Accepts relative paths and absolute paths
 * inside the root; rejects anything that escapes it.
 */
export function repoPath(root: string, input: string): string {
  if (!input || input.includes("\0")) throw new HttpError(400, "path is required");
  const abs = path.resolve(root, input);
  const rel = path.relative(root, abs);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel))
    throw new HttpError(400, "path must be inside the repository");
  return rel.split(path.sep).join("/");
}

export async function startServer(host: LiveHost, options: ServerOptions = {}): Promise<LiveServer> {
  const bind = options.host ?? "127.0.0.1";
  if (!LOOPBACK.has(bind)) throw new Error("the live server only binds to loopback addresses");
  const token = randomBytes(24).toString("base64url");
  const tokenBytes = Buffer.from(token);
  const heartbeatMs = (options.heartbeatSeconds ?? 15) * 1000;
  let port = 0;
  const clients = new Set<ServerResponse>();

  const allowedHosts = () => {
    const names = bind === "::1" ? ["[::1]", "localhost"] : ["127.0.0.1", "localhost"];
    return new Set(names.map((n) => `${n}:${port}`));
  };

  const checkAccess = (req: IncomingMessage, url: URL) => {
    if (!LOOPBACK.has(req.socket.remoteAddress ?? "")) throw new HttpError(403, "local connections only");
    if (!allowedHosts().has(req.headers.host ?? "")) throw new HttpError(403, "bad Host header");
    const origin = req.headers.origin;
    if (origin !== undefined && !allowedHosts().has(origin.replace(/^http:\/\//, "")))
      throw new HttpError(403, "cross-origin requests are not allowed");
    if (url.pathname === "/api/health" || !url.pathname.startsWith("/api/")) return;
    const header = req.headers.authorization;
    const given = header?.startsWith("Bearer ") ? header.slice(7) : url.searchParams.get("token");
    const bytes = Buffer.from(given ?? "");
    if (bytes.length !== tokenBytes.length || !timingSafeEqual(bytes, tokenBytes))
      throw new HttpError(401, "missing or wrong token");
  };

  const send = (res: ServerResponse, status: number, body: unknown, type = "application/json") => {
    const text = type === "application/json" ? JSON.stringify(body) : String(body);
    res.writeHead(status, {
      "content-type": `${type}; charset=utf-8`,
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
    });
    res.end(text);
  };

  const readJson = async (req: IncomingMessage): Promise<Record<string, unknown>> => {
    if (!(req.headers["content-type"] ?? "").startsWith("application/json"))
      throw new HttpError(415, "send application/json");
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) throw new HttpError(413, "body too large");
      chunks.push(chunk);
    }
    if (size === 0) return {};
    try {
      const value = JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
      if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error();
      return value as Record<string, unknown>;
    } catch {
      throw new HttpError(400, "body must be a JSON object");
    }
  };

  const optionalString = (v: unknown, name: string): string | undefined => {
    if (v === undefined) return undefined;
    if (typeof v !== "string") throw new HttpError(400, `${name} must be a string`);
    return v;
  };

  const events = (req: IncomingMessage, res: ServerResponse, url: URL) => {
    const lastId = Number(req.headers["last-event-id"] ?? url.searchParams.get("after") ?? host.seq);
    let sent = Number.isFinite(lastId) && lastId >= 0 ? lastId : host.seq;
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
      "x-content-type-options": "nosniff",
    });
    const write = (u: UpdateRecord) => {
      if (u.seq <= sent) return;
      sent = u.seq;
      res.write(`id: ${u.seq}\nevent: update\ndata: ${JSON.stringify(u)}\n\n`);
    };
    // Subscribe first, then replay what was missed: nothing falls between the two.
    const buffered: UpdateRecord[] = [];
    let replaying = true;
    const onUpdate = (u: UpdateRecord) => (replaying ? buffered.push(u) : write(u));
    host.on("update", onUpdate);
    // Flags follow their update live; they are not replayed (GET /api/flags has them all).
    const onFlag = (f: Flag) => res.write(`event: flag\ndata: ${JSON.stringify(f)}\n\n`);
    host.on("flag", onFlag);
    for (let batch = host.store.updates({ afterSeq: sent }); batch.length;) {
      batch.forEach(write);
      batch = host.store.updates({ afterSeq: sent });
    }
    buffered.forEach(write);
    replaying = false;
    res.write(`event: ready\ndata: ${JSON.stringify({ seq: sent })}\n\n`);
    clients.add(res);
    const beat = setInterval(() => res.write(": keep-alive\n\n"), heartbeatMs);
    req.on("close", () => {
      clearInterval(beat);
      host.off("update", onUpdate);
      host.off("flag", onFlag);
      clients.delete(res);
    });
  };

  const fileInfo = (rel: string) => {
    const g = host.graph;
    const index = g.files.findIndex((f) => f.path === rel);
    if (index < 0) throw new HttpError(404, `not in the graph: ${rel}`);
    const imports: string[] = [];
    const importedBy: string[] = [];
    for (const [from, to] of g.edges) {
      if (from === index) imports.push(g.files[to]!.path);
      if (to === index) importedBy.push(g.files[from]!.path);
    }
    const packages = g.packageEdges.filter(([from]) => from === index).map(([, p]) => g.packages[p]!.name);
    const entry = g.entryPoints.find((e) => e.file === index);
    const cycle = g.cycles.find((c) => c.includes(index));
    return {
      file: g.files[index],
      imports,
      importedBy,
      packages,
      entryReasons: entry?.reasons ?? [],
      cycle: cycle ? cycle.map((i) => g.files[i]!.path) : null,
    };
  };

  /** A listed file's text, for the map's source view (07 T20). */
  const source = (rel: string): string => {
    if (/^\.env(\.|$)/.test(path.posix.basename(rel)) || !host.graph.files.some((f) => f.path === rel))
      throw new HttpError(404, `not in the graph: ${rel}`);
    let real: string;
    try {
      real = realpathSync(path.join(host.root, rel));
    } catch {
      throw new HttpError(404, "the file no longer exists");
    }
    const inside = path.relative(realpathSync(host.root), real);
    if (inside.startsWith("..") || path.isAbsolute(inside)) throw new HttpError(400, "path must be inside the repository");
    const info = statSync(real);
    if (!info.isFile()) throw new HttpError(404, "not a file");
    if (info.size > MAX_SOURCE_BYTES) throw new HttpError(413, "file too large to show");
    return readFileSync(real, "utf8");
  };

  const TYPES: Record<string, string> = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".svg": "image/svg+xml",
    ".json": "application/json",
    ".woff2": "font/woff2",
  };
  /** The live map: static files only, from `appDir`, never outside it. */
  const app = (res: ServerResponse, p: string) => {
    const dir = options.appDir;
    if (!dir || !existsSync(path.join(dir, "index.html"))) {
      return send(res, 404, "The live map isn't built. Run `pnpm --filter @repomind/app build`.", "text/plain");
    }
    let rel: string;
    try {
      rel = p === "/" ? "index.html" : decodeURIComponent(p.slice(1));
    } catch {
      throw new HttpError(404, "not found");
    }
    const file = path.resolve(dir, rel);
    const inside = path.relative(dir, file);
    if (rel.includes("\0") || inside.startsWith("..") || path.isAbsolute(inside)) throw new HttpError(404, "not found");
    const type = TYPES[path.extname(file)];
    if (!type || !existsSync(file) || !statSync(file).isFile()) throw new HttpError(404, "not found");
    res.writeHead(200, {
      "content-type": `${type}; charset=utf-8`,
      "cache-control": rel.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "x-frame-options": "DENY",
      "content-security-policy":
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    });
    res.end(readFileSync(file));
  };

  const route = async (req: IncomingMessage, res: ServerResponse, url: URL) => {
    const method = req.method ?? "GET";
    const p = url.pathname;
    if (method === "GET" && !p.startsWith("/api/")) return app(res, p);
    if (method === "GET" && p === "/api/updates") {
      const after = Number(url.searchParams.get("after") ?? 0);
      const limit = Number(url.searchParams.get("limit") ?? 500);
      if (!Number.isInteger(after) || after < 0) throw new HttpError(400, "after must be a whole number");
      if (!Number.isInteger(limit) || limit < 1 || limit > 1000) throw new HttpError(400, "limit must be 1 to 1000");
      const session = url.searchParams.get("session") ?? undefined;
      return send(res, 200, host.store.updates({ afterSeq: after, limit, ...(session ? { sessionId: session } : {}) }));
    }
    const snapshotMatch = /^\/api\/snapshots\/([0-9a-f]{32})$/.exec(p);
    if (method === "GET" && snapshotMatch) {
      const graph = host.store.snapshot(snapshotMatch[1]!);
      if (!graph) return send(res, 404, { error: "no such snapshot (only recent session snapshots are kept)" });
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      return res.end(serializeGraph(graph));
    }
    const sessionMatch = /^\/api\/sessions\/([0-9a-f-]{36})(\/end)?$/.exec(p);
    if (method === "GET" && p === "/api/health") return send(res, 200, { ok: true, name: "repomind-live" });
    if (method === "GET" && p === "/api/graph") {
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
      return res.end(serializeGraph(host.graph));
    }
    if (method === "GET" && p === "/api/status")
      return send(res, 200, {
        seq: host.seq,
        hash: host.hash,
        files: host.graph.files.length,
        root: host.root,
        editor: options.editor ?? "vscode",
      });
    if (method === "GET" && p === "/api/overview") {
      const budget = Number(url.searchParams.get("budget") ?? 2000);
      if (!Number.isInteger(budget) || budget < 100 || budget > 50_000)
        throw new HttpError(400, "budget must be an integer from 100 to 50000");
      return send(res, 200, host.overview(budget).text, "text/plain");
    }
    if (method === "GET" && p === "/api/file")
      return send(res, 200, fileInfo(repoPath(host.root, url.searchParams.get("path") ?? "")));
    if (method === "GET" && p === "/api/source")
      return send(res, 200, source(repoPath(host.root, url.searchParams.get("path") ?? "")), "text/plain");
    if (method === "GET" && p === "/api/events") return events(req, res, url);
    if (method === "GET" && p === "/api/sessions") return send(res, 200, host.store.sessions());
    if (method === "POST" && p === "/api/sessions") {
      const body = await readJson(req);
      const label = optionalString(body.label, "label");
      const agent = optionalString(body.agent, "agent");
      return send(res, 201, host.startSession({ ...(label ? { label } : {}), ...(agent ? { agent } : {}) }));
    }
    if (sessionMatch && method === "POST" && sessionMatch[2]) {
      const s = host.endSession(sessionMatch[1]!);
      return s ? send(res, 200, s) : send(res, 404, { error: "no such session" });
    }
    if (sessionMatch && method === "GET" && !sessionMatch[2]) {
      const result = host.sessionDiff(sessionMatch[1]!);
      if (!result) return send(res, 404, { error: "no such session" });
      const flags = host.currentFlags(sessionMatch[1]!) ?? [];
      return send(res, 200, {
        ...result,
        flags,
        text: [formatHealthFlags(flags), formatGraphDiff(result.diff)].join("\n\n"),
      });
    }
    if (method === "POST" && p === "/api/hooks") {
      const body = await readJson(req);
      const event = body.event;
      if (event !== "session-start" && event !== "post-edit" && event !== "stop" && event !== "session-end")
        throw new HttpError(400, "event must be session-start, post-edit, stop or session-end");
      const agent = optionalString(body.agent, "agent") ?? "agent";
      const externalId = optionalString(body.externalId, "externalId");
      const paths = body.paths;
      if (paths !== undefined && (!Array.isArray(paths) || paths.length > 200 || paths.some((x) => typeof x !== "string")))
        throw new HttpError(400, "paths must be an array of at most 200 strings");
      const input: HookInput = {
        event,
        agent,
        ...(externalId ? { externalId } : {}),
        ...(paths ? { paths: paths as string[] } : {}),
        ...(body.stopActive === true ? { stopActive: true } : {}),
      };
      return send(res, 200, await host.hook(input));
    }
    if (method === "GET" && p === "/api/flags") {
      const session = url.searchParams.get("session");
      if (!session) return send(res, 200, { raised: host.store.flags() });
      const current = host.currentFlags(session);
      if (!current) return send(res, 404, { error: "no such session" });
      return send(res, 200, { current, raised: host.store.flags({ sessionId: session }) });
    }
    throw new HttpError(404, "not found");
  };

  const server: Server = createServer((req, res) => {
    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://localhost");
    } catch {
      return send(res, 400, { error: "bad request" });
    }
    (async () => {
      checkAccess(req, url);
      await route(req, res, url);
    })().catch((error: unknown) => {
      if (res.headersSent) return void res.end();
      if (error instanceof HttpError) send(res, error.status, { error: error.message });
      else send(res, 500, { error: "internal error" });
    });
  });
  server.on("connection", (socket) => {
    if (!LOOPBACK.has(socket.remoteAddress ?? "")) socket.destroy();
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, bind, () => resolve());
  });
  port = (server.address() as AddressInfo).port;
  const url = `http://${bind === "::1" ? "[::1]" : "127.0.0.1"}:${port}`;

  const discovery = path.join(host.root, ".repomind", "live.json");
  if (options.writeDiscoveryFile !== false) {
    ensureStateDir(host.root);
    const info: DiscoveryInfo = { pid: process.pid, url, port, token, root: host.root };
    writeFileSync(discovery, `${JSON.stringify(info, null, 2)}\n`, { mode: 0o600 });
  }

  return {
    url,
    port,
    token,
    async close() {
      for (const res of clients) res.end();
      clients.clear();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      // Remove the discovery file only if it still names this server (another may have taken over).
      if (options.writeDiscoveryFile !== false && readDiscovery(host.root)?.token === token) rmSync(discovery, { force: true });
    },
  };
}

/** `.repomind/live.json` of a repository, or null when missing or unreadable. */
export function readDiscovery(root: string): DiscoveryInfo | null {
  try {
    const info = JSON.parse(readFileSync(path.join(root, ".repomind", "live.json"), "utf8")) as DiscoveryInfo;
    return typeof info.url === "string" && typeof info.token === "string" ? info : null;
  } catch {
    return null;
  }
}

/** The discovery info of a live server that answers right now, or null. */
export async function findLiveServer(root: string, timeoutMs = 500): Promise<DiscoveryInfo | null> {
  const info = readDiscovery(root);
  if (!info) return null;
  try {
    const res = await fetch(`${info.url}/api/health`, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok ? info : null;
  } catch {
    return null;
  }
}
