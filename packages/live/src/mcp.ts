/**
 * MCP server (RM-1808, 05 §14): gives coding agents the exact import graph of the repository they
 * are editing. Every tool answers in compact text (≤ 200 lines) plus `structuredContent`, and is
 * described by *when* to call it. Each connection is an agent session: `repomind_session_report`
 * tells the agent what it has changed structurally since it connected.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  checkChange,
  closestPaths,
  createIndex,
  ENGINE_VERSION,
  findDuplicates,
  findFiles,
  fingerprintFunctions,
  formatDuplicates,
  formatGraphDiff,
  formatHealthFlags,
  neighbors,
  repoAreas,
  shortestPath,
  type GraphIndex,
  type RepoAreas,
  type RepoGraph,
} from "@repomind/core";
import { z } from "zod";
import { LiveHost } from "./host";
import { findLiveServer, repoPath, startServer, type LiveServer } from "./server";
import type { Session } from "./store";

const MAX_LINES = 200;

export interface McpOptions {
  /** Agent name for the session when the client doesn't say. */
  agent?: string;
}

class ToolError extends Error {
  constructor(
    message: string,
    readonly data: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Caps a list of lines, saying how many were left out. */
function capped(lines: string[], max = MAX_LINES): string[] {
  return lines.length <= max ? lines : [...lines.slice(0, max - 1), `… and ${lines.length - (max - 1)} more`];
}

const ok = (text: string, structured: Record<string, unknown>): CallToolResult => ({
  content: [{ type: "text", text }],
  structuredContent: structured,
});

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function createMcpServer(host: LiveHost, options: McpOptions = {}): McpServer {
  const server = new McpServer(
    { name: "repomind", version: ENGINE_VERSION },
    {
      instructions:
        "RepoMind knows the exact import graph of this repository and keeps it current as files change. " +
        "Call repomind_overview first to orient, repomind_check_change before editing shared files or deleting/renaming any file, " +
        "and repomind_session_report before you finish to see what you changed structurally.",
    },
  );

  // Indexes are cached per graph: the live graph swaps its graph object on every change.
  let cached: { graph: RepoGraph; ix: GraphIndex; areas?: RepoAreas } | undefined;
  const index = () => {
    if (cached?.graph !== host.graph) cached = { graph: host.graph, ix: createIndex(host.graph) };
    return cached;
  };
  const areasOf = () => {
    const c = index();
    return (c.areas ??= repoAreas(c.graph));
  };

  let session: Session | undefined;
  const ensureSession = () => {
    if (session) return session;
    const client = server.server.getClientVersion();
    session = host.startSession({ agent: client?.name ?? options.agent ?? "mcp", label: "MCP connection" });
    return session;
  };
  server.server.oninitialized = () => void ensureSession();
  const previousClose = server.server.onclose;
  server.server.onclose = () => {
    previousClose?.();
    if (session) host.endSession(session.id);
  };

  /** Brings the graph up to date (pending watcher batches, plus the paths the agent named). */
  const fresh = (paths: string[] = []) => host.refresh(paths);

  /** Resolves a user path to a file index, or throws with the closest matches. */
  const fileIndex = (input: string): { path: string; i: number } => {
    let rel: string;
    try {
      rel = repoPath(host.root, input);
    } catch {
      throw new ToolError(`"${input}" is not a path inside this repository.`);
    }
    const i = index().ix.pathIndex.get(rel);
    if (i === undefined) {
      const suggestions = closestPaths(host.graph, rel, 5);
      throw new ToolError(
        `No file "${rel}" in the graph (it may not exist, be ignored, or not be JS/TS).` +
          (suggestions.length ? ` Closest: ${suggestions.join(", ")}` : ""),
        { path: rel, suggestions },
      );
    }
    return { path: rel, i };
  };

  /** Wraps a handler: tool errors become isError results with suggestions. */
  const handle =
    <A>(fn: (args: A) => Promise<CallToolResult>) =>
    async (args: A): Promise<CallToolResult> => {
      ensureSession();
      try {
        return await fn(args);
      } catch (error) {
        if (error instanceof ToolError)
          return {
            isError: true,
            content: [{ type: "text", text: error.message }],
            structuredContent: { error: error.message, ...error.data },
          };
        throw error;
      }
    };

  const pathArg = z
    .string()
    .min(1)
    .max(1024)
    .describe("File path, relative to the repository root (absolute paths inside it work too)");
  const depthArg = (d: number) =>
    z.number().int().min(1).max(5).default(d).describe("How many import hops to follow (1–5)");

  server.registerTool(
    "repomind_overview",
    {
      title: "Repository overview",
      description:
        "Call this FIRST when you start working in this repository, before opening files to orient yourself. " +
        "Returns what the project is, its layers (which parts may import which), areas with sizes, the most-imported core files, " +
        "entry points, main packages and import cycles, within a token budget. Replaces opening dozens of files to find your way.",
      inputSchema: {
        budget_tokens: z
          .number()
          .int()
          .min(200)
          .max(8000)
          .default(2000)
          .describe("Approximate size of the answer in tokens"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    handle(async ({ budget_tokens }) => {
      await fresh();
      const o = host.overview(budget_tokens);
      const areas = areasOf();
      return ok(o.text, {
        tokens: o.tokens,
        omitted: o.omitted,
        layers: areas.layers,
        areas: areas.areas.slice(0, 50).map(({ dir, files, loc }) => ({ dir, files, loc })),
      });
    }),
  );

  server.registerTool(
    "repomind_dependents",
    {
      title: "What uses this file",
      description:
        "Call this BEFORE changing a file's exports or behavior, renaming, moving or deleting it: lists every file that imports it, " +
        "directly (depth 1) and through other files (depth 2+), grouped by depth, with affected entry points. " +
        "Use it to find every call site you must update.",
      inputSchema: {
        path: pathArg,
        depth: depthArg(2),
        include_type_only: z
          .boolean()
          .default(false)
          .describe("Also follow type-only imports (they break the build, not runtime)"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    handle(async ({ path, depth, include_type_only }) => {
      await fresh([path]);
      const { ix } = index();
      const f = fileIndex(path);
      const layers = neighbors(ix, f.i, { direction: "in", depth, includeTypeOnly: include_type_only });
      const files = ix.graph.files;
      const entries = new Set(ix.graph.entryPoints.map((e) => e.file));
      const total = layers.reduce((n, l) => n + l.length, 0);
      const lines = [
        `${f.path}: ${plural(total, "dependent")} within ${depth} hop${depth === 1 ? "" : "s"}${include_type_only ? "" : " (runtime imports)"}`,
      ];
      layers.forEach((layer, d) => {
        lines.push(`Depth ${d + 1} (${layer.length}):`);
        for (const i of layer) lines.push(`  ${files[i]!.path}${entries.has(i) ? "  [entry point]" : ""}`);
      });
      if (total === 0) lines.push("Nothing imports this file.");
      return ok(capped(lines).join("\n"), {
        path: f.path,
        total,
        byDepth: layers.map((l) => l.map((i) => files[i]!.path)),
        entryPoints: layers
          .flat()
          .filter((i) => entries.has(i))
          .map((i) => files[i]!.path),
      });
    }),
  );

  server.registerTool(
    "repomind_dependencies",
    {
      title: "What this file uses",
      description:
        "Call this to understand a file before editing it: the files it imports (by depth) and the external packages it uses. " +
        "Cheaper than opening each import to see where it leads.",
      inputSchema: { path: pathArg, depth: depthArg(1) },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    handle(async ({ path, depth }) => {
      await fresh([path]);
      const { ix } = index();
      const f = fileIndex(path);
      const g = ix.graph;
      const layers = neighbors(ix, f.i, { direction: "out", depth, includeTypeOnly: true });
      const packages = g.packageEdges.filter(([from]) => from === f.i).map(([, p]) => g.packages[p]!.name);
      const unresolved = g.diagnostics.unresolved
        .filter((u) => u.file === f.i)
        .map((u) => `${u.specifier} (${u.code})`);
      const lines = [`${f.path} imports:`];
      layers.forEach((layer, d) => {
        lines.push(`Depth ${d + 1} (${layer.length}):`);
        for (const i of layer) lines.push(`  ${g.files[i]!.path}`);
      });
      if (layers.length === 0) lines.push("  no files");
      if (packages.length) lines.push(`Packages: ${packages.join(", ")}`);
      if (unresolved.length) lines.push(`Unresolved: ${unresolved.join(", ")}`);
      return ok(capped(lines).join("\n"), {
        path: f.path,
        byDepth: layers.map((l) => l.map((i) => g.files[i]!.path)),
        packages,
        unresolved,
      });
    }),
  );

  server.registerTool(
    "repomind_check_change",
    {
      title: "Check a change before making it",
      description:
        "Call this BEFORE editing shared code, and before deleting or renaming any file: for the files you plan to touch, " +
        "returns the blast radius (how many files depend on them, by area), affected entry points, and warnings " +
        "(public entry points, import cycles, layer rules, existing broken imports). New files you plan to create are fine to include.",
      inputSchema: {
        paths: z.array(pathArg).min(1).max(50).describe("Files you plan to change"),
        intent: z.enum(["edit", "delete", "rename"]).default("edit"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    handle(async ({ paths, intent }) => {
      const rels = paths.map((p) => {
        try {
          return repoPath(host.root, p);
        } catch {
          throw new ToolError(`"${p}" is not a path inside this repository.`);
        }
      });
      await fresh(rels);
      const { ix } = index();
      const c = checkChange(ix, rels, { intent, areas: areasOf() });
      const lines: string[] = [];
      const d = c.dependents;
      lines.push(
        `Blast radius: ${plural(d.total, "file")} depend on this at runtime (${d.direct} directly)` +
          (d.typeOnlyExtra ? `, plus ${d.typeOnlyExtra} through type-only imports` : "") +
          (d.byDepth.length ? `; by depth ${d.byDepth.join(", ")}` : "") +
          ".",
      );
      if (c.byArea.length)
        lines.push(
          `By area: ${c.byArea
            .slice(0, 8)
            .map((a) => `${a.area} ${a.count}`)
            .join(", ")}`,
        );
      if (c.entryPoints.length)
        lines.push(
          `Entry points affected (${c.entryPoints.length}): ${c.entryPoints
            .slice(0, 10)
            .map((e) => e.path)
            .join(", ")}${c.entryPoints.length > 10 ? ", …" : ""}`,
        );
      if (c.warnings.length) {
        lines.push("Warnings:");
        for (const w of c.warnings) lines.push(`  - ${w}`);
      } else lines.push("No warnings.");
      lines.push("Files:");
      for (const f of c.files)
        lines.push(
          `  ${f.path}: ${plural(f.importers, "importer")}` +
            (f.area ? `, area ${f.area}` : "") +
            (f.layer !== null ? ` (layer ${f.layer} of ${c.layers})` : ""),
        );
      for (const u of c.unknown) lines.push(`  ${u.path}: not in the graph (new file?)`);
      const wanted = new Set(rels);
      const open = (host.currentFlags(ensureSession().id) ?? []).filter((f) =>
        f.files.some((p) => wanted.has(p)),
      );
      if (open.length) {
        lines.push("Already flagged in this session for these files:");
        lines.push(formatHealthFlags(open, { max: 5, indent: "  " }));
      }
      return ok(capped(lines).join("\n"), { ...c, flags: open } as unknown as Record<string, unknown>);
    }),
  );

  server.registerTool(
    "repomind_find",
    {
      title: "Find files",
      description:
        'Call this to locate the files that handle something ("auth session", "payment webhook", "useCart") instead of ' +
        "listing folders or grepping. Ranks by file and folder names, then by how widely each file is imported. Deterministic; no file contents.",
      inputSchema: {
        query: z.string().min(1).max(200),
        limit: z.number().int().min(1).max(50).default(15),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    handle(async ({ query, limit }) => {
      await fresh();
      const found = findFiles(index().ix, query, limit);
      const text = found.length
        ? found
            .map((f) => `${f.path}  (${plural(f.importers, "importer")}; matched ${f.matched.join(", ")})`)
            .join("\n")
        : `No file names match "${query}". Try other words, or repomind_overview to see the areas.`;
      return ok(text, { query, results: found });
    }),
  );

  server.registerTool(
    "repomind_path",
    {
      title: "How A reaches B",
      description:
        "Call this to see how one file depends on another: the shortest chain of imports from `from` to `to`. " +
        "Useful to explain an unexpected dependency or a cycle before changing it.",
      inputSchema: { from: pathArg, to: pathArg },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    handle(async ({ from, to }) => {
      await fresh([from, to]);
      const { ix } = index();
      const a = fileIndex(from);
      const b = fileIndex(to);
      const chain = shortestPath(ix, a.i, b.i);
      const files = ix.graph.files;
      if (chain) {
        const paths = chain.map((i) => files[i]!.path);
        return ok(`${paths.length - 1} hop${paths.length === 2 ? "" : "s"}:\n${paths.join("\n  → ")}`, {
          chain: paths,
          reversed: false,
        });
      }
      const back = shortestPath(ix, b.i, a.i);
      if (back) {
        const paths = back.map((i) => files[i]!.path);
        return ok(`${a.path} does not depend on ${b.path}, but the reverse holds:\n${paths.join("\n  → ")}`, {
          chain: paths,
          reversed: true,
        });
      }
      return ok(`No import chain between ${a.path} and ${b.path} in either direction.`, {
        chain: null,
        reversed: false,
      });
    }),
  );

  server.registerTool(
    "repomind_similar_functions",
    {
      title: "Functions that already do this",
      description:
        "Call this BEFORE writing a new helper or utility function: pass your draft as `code` and get the existing functions " +
        "in this repository that do the same thing (matched by structure, so different names don't hide them). Reuse one instead " +
        "of adding a copy. With `path` instead, lists near-copies of that file's functions. With neither, lists the repository's " +
        "near-duplicate groups.",
      inputSchema: {
        code: z.string().max(20_000).optional().describe("A draft function (or just its body)"),
        path: z.string().optional().describe("A file: near-copies of its functions"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    handle(async ({ code, path: target }) => {
      await fresh();
      await host.functionsReady();
      if (code !== undefined) {
        const DRAFT = "\0draft";
        let draft = fingerprintFunctions(code, 25);
        if (draft.length === 0) draft = fingerprintFunctions(`function draft() {\n${code}\n}`, 25);
        if (draft.length === 0) return ok("The draft is too short to compare (write at least a few statements).", { matches: [] });
        const groups = findDuplicates(new Map([...host.functionIndex(), [DRAFT, draft]]), { minTokens: 25, threshold: 0.5 });
        const matches = groups
          .filter((g) => g.functions.some((f) => f.path === DRAFT))
          .flatMap((g) => g.functions.filter((f) => f.path !== DRAFT).map((f) => ({ ...f, similarity: g.similarity })));
        if (matches.length === 0) return ok("No existing function looks like this draft. Writing it is fine.", { matches: [] });
        const lines = [`Existing functions that do the same (${matches.length}) — reuse one instead of adding a copy:`];
        for (const m of matches) lines.push(`- ${m.path}:${m.line}-${m.endLine}  ${m.name} (${Math.round(m.similarity * 100)}% alike)`);
        return ok(lines.join("\n"), { matches });
      }
      let groups = host.duplicates();
      if (target !== undefined) {
        const rel = fileIndex(target).path;
        groups = groups.filter((g) => g.functions.some((f) => f.path === rel));
      }
      return ok(capped(formatDuplicates(groups).split("\n")).join("\n"), { groups });
    }),
  );

  server.registerTool(
    "repomind_session_report",
    {
      title: "What you changed",
      description:
        "Call this BEFORE you finish a task (and whenever you want to check your work): the structural changes since this " +
        "session started — first any problems to fix (new import cycles, broken imports, layer violations, oversized files, functions copied from existing code, unused new files, each with a fix), " +
        "then files added or removed, imports added or removed, entry points " +
        "and packages changed. Fix anything unintended before handing back.",
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    handle(async () => {
      await fresh();
      const s = ensureSession();
      const result = host.sessionDiff(s.id);
      if (!result) throw new ToolError("This session's starting snapshot is missing.");
      const flags = host.currentFlags(s.id) ?? [];
      const lines = [`Session since ${s.startedAt}:`];
      if (flags.length) {
        lines.push(`Problems to fix before you finish (${flags.length}):`);
        lines.push(formatHealthFlags(flags, { max: 8, indent: "  " }));
        lines.push("");
      }
      lines.push(formatGraphDiff(result.diff, { maxLines: MAX_LINES - 30 }));
      return ok(capped(lines).join("\n"), { session: s, diff: result.diff, flags });
    }),
  );

  return server;
}

/**
 * Runs the MCP server over stdio for one repository (what `npx repomind mcp` starts): watches the
 * folder for the life of the connection. Nothing but protocol messages is written to stdout.
 */
export async function runMcpStdio(options: {
  root: string;
  agent?: string;
}): Promise<{ close(): Promise<void> }> {
  const host = await LiveHost.start({ root: options.root });
  const server = createMcpServer(host, options.agent ? { agent: options.agent } : {});
  // Serve the local API too, so agent hooks (`repomind hook`) reach this warm graph instead of
  // analyzing from scratch. If `repomind live` already serves it, leave that one in charge.
  let api: LiveServer | undefined;
  if (!(await findLiveServer(host.root))) api = await startServer(host).catch(() => undefined);
  const transport = new StdioServerTransport();
  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    // Set before anything runs: closing the server closes the transport, which calls this again.
    if (closing) return closing;
    let done!: () => void;
    closing = new Promise<void>((resolve) => (done = resolve));
    void (async () => {
      await server.close().catch(() => undefined);
      await api?.close().catch(() => undefined);
      await host.close();
      done();
    })();
    return closing;
  };
  transport.onclose = () => void close();
  await server.connect(transport);
  return { close };
}
