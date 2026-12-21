/** The `repomind` commands (RM-1810). Each returns an exit code. */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  analyze,
  diffGraphs,
  findDuplicates,
  formatDuplicates,
  FunctionIndex,
  formatGraphDiff,
  fixPrompt,
  formatHealthFlags,
  functionKey,
  healthFlags,
  overview,
  type HealthFlag,
  type HealthOptions,
  type RepoGraph,
} from "@repomind/core";
import {
  LiveHost,
  runMcpStdio,
  SessionStore,
  startServer,
  STATE_DIR,
  type Editor,
  type Flag,
  type UpdateRecord,
} from "@repomind/live";
import { openBrowser } from "./browser";
import { exportGraph, printDiff, type DIFF_FORMATS, type ExportOptions } from "./export";
import { exportRef } from "./git";
import { EXIT, UsageError, type Output } from "./output";

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function analyzeRoot(root: string): Promise<RepoGraph> {
  return (await analyze({ root, mode: "local" })).graph;
}

export function resolveRoot(dir: string | undefined): string {
  const root = path.resolve(dir ?? ".");
  if (!existsSync(root)) throw new UsageError(`no such folder: ${root}`);
  return root;
}

// ── mcp ────────────────────────────────────────────────────────────────────────

export async function mcp(root: string, options: { agent?: string }): Promise<number> {
  const server = await runMcpStdio({ root, ...(options.agent ? { agent: options.agent } : {}) });
  // Stay up until the client closes stdin, then shut down cleanly.
  await new Promise<void>((resolve) => {
    process.stdin.once("end", resolve);
    process.stdin.once("close", resolve);
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
  await server.close();
  return EXIT.ok;
}

// ── overview ───────────────────────────────────────────────────────────────────

export async function overviewCommand(
  root: string,
  options: { budget: number; json: boolean },
  out: Output,
): Promise<number> {
  const o = overview(await analyzeRoot(root), { budgetTokens: options.budget, title: path.basename(root) });
  out.line(options.json ? JSON.stringify(o, null, 2) : o.text);
  return EXIT.ok;
}

// ── dupes ──────────────────────────────────────────────────────────────────────

export async function dupesCommand(
  root: string,
  options: { json: boolean; minTokens: number; threshold: number },
  out: Output,
): Promise<number> {
  const graph = await analyzeRoot(root);
  const index = new FunctionIndex(root);
  await index.sync(graph);
  const groups = findDuplicates(index.functions, { minTokens: options.minTokens, threshold: options.threshold });
  out.line(options.json ? JSON.stringify({ groups }, null, 2) : formatDuplicates(groups));
  return EXIT.ok;
}

// ── export, diff ───────────────────────────────────────────────────────────────

export async function exportCommand(root: string, options: ExportOptions, out: Output): Promise<number> {
  return exportGraph(root, await analyzeRoot(root), options, out);
}

/** Structure changes from `base` to `head` (the working tree when absent). Never touches the checkout. */
export async function diffCommand(
  root: string,
  refs: { base: string; head?: string },
  options: { format: (typeof DIFF_FORMATS)[number]; maxLines: number },
  out: Output,
): Promise<number> {
  const base = await loadBase(root, refs.base);
  try {
    const head = refs.head ? await loadBase(root, refs.head) : null;
    try {
      const graph = head?.graph ?? (await analyzeRoot(root));
      return await printDiff(base.graph, graph, diffGraphs(base.graph, graph), { ...options, label: base.label }, out);
    } finally {
      head?.cleanup?.();
    }
  } finally {
    base.cleanup?.();
  }
}

// ── report ─────────────────────────────────────────────────────────────────────

interface Base {
  graph: RepoGraph;
  label: string;
  /** The base's files on disk (git refs only), until `cleanup`. */
  dir?: string;
}

/** Duplicate detection against a git ref (RM-1805): functions the base already had aren't reported. */
async function duplicatesSince(base: Base, root: string, graph: RepoGraph): Promise<HealthOptions> {
  if (!base.dir) return {}; // a session keeps its graph, not its source
  const [before, now] = [new FunctionIndex(base.dir), new FunctionIndex(root)];
  await Promise.all([before.sync(base.graph), now.sync(graph)]);
  const baseFunctions = new Set<string>();
  for (const [p, fns] of before.functions) for (const fn of fns) baseFunctions.add(functionKey(p, fn));
  return { duplicates: { groups: findDuplicates(now.functions), baseFunctions } };
}

/** The base to compare against: a session (latest by default) or a git ref. */
async function loadBase(root: string, since: string | undefined): Promise<Base & { cleanup?: () => void }> {
  const wantsSession = since === undefined || since === "session" || SESSION_ID.test(since);
  if (wantsSession) {
    if (!existsSync(path.join(root, STATE_DIR, "live.db")))
      throw new UsageError(
        "no sessions recorded here yet: run `repomind mcp` (through your agent) or `repomind live` first, or use --since <git-ref>",
      );
    const store = SessionStore.open(root);
    try {
      const session =
        since && SESSION_ID.test(since) ? store.session(since) : store.sessions({ limit: 1 })[0];
      if (!session)
        throw new UsageError(
          since ? `no session ${since}` : "no sessions recorded yet; use --since <git-ref>",
        );
      const graph = store.snapshot(session.baseHash);
      if (!graph) throw new Error(`session ${session.id} has no starting snapshot`);
      const label = `session ${session.id.slice(0, 8)} (${session.agent}${session.label ? `, ${session.label}` : ""}, started ${session.startedAt})`;
      return { graph, label };
    } finally {
      store.close();
    }
  }
  const base = await exportRef(root, since);
  try {
    return {
      graph: await analyzeRoot(base.dir),
      label: `${since} (${base.sha.slice(0, 10)})`,
      dir: base.dir,
      cleanup: base.cleanup,
    };
  } catch (error) {
    base.cleanup();
    throw error;
  }
}

export async function report(
  root: string,
  options: { since?: string; json: boolean; maxLines: number },
  out: Output,
): Promise<number> {
  const base = await loadBase(root, options.since);
  try {
    const current = await analyzeRoot(root);
    const diff = diffGraphs(base.graph, current);
    const flags = healthFlags(base.graph, current, { diff, ...(await duplicatesSince(base, root, current)) });
    if (options.json) out.line(JSON.stringify({ since: base.label, flags, diff }, null, 2));
    else {
      out.line(out.style("dim", `Since ${base.label}`));
      if (flags.length) {
        out.line(out.style("bold", `Problems to fix (${flags.length}):`));
        out.line(formatHealthFlags(flags, { max: 10, indent: "  " }));
        out.line("");
      }
      out.line(formatGraphDiff(diff, { maxLines: options.maxLines }));
    }
    return EXIT.ok;
  } finally {
    base.cleanup?.();
  }
}

/** `repomind fix`: the problems since a session or ref, as an instruction to paste into an agent. */
export async function fix(
  root: string,
  options: { since?: string; json: boolean; max: number },
  out: Output,
): Promise<number> {
  const base = await loadBase(root, options.since);
  try {
    const current = await analyzeRoot(root);
    const flags = healthFlags(base.graph, current, await duplicatesSince(base, root, current));
    const prompt = fixPrompt(flags, { when: "manual", max: options.max });
    if (options.json) out.line(JSON.stringify({ since: base.label, flags, prompt }, null, 2));
    else if (prompt) out.line(prompt);
    else out.note(`Nothing to fix since ${base.label}.`);
    return EXIT.ok;
  } finally {
    base.cleanup?.();
  }
}

// ── check ──────────────────────────────────────────────────────────────────────

export interface Finding {
  /** "cycle" and "unresolved" for whole-repo checks; a health flag kind with --base. */
  kind: string;
  severity: HealthFlag["severity"];
  path: string;
  line: number;
  message: string;
  /** What to do about it (flags from --base). */
  fix?: string;
}

/** Every import cycle and broken import in the repository (no baseline to compare with). */
export function findings(graph: RepoGraph): Finding[] {
  const lineOf = (file: string, specifier: string) => {
    const index = graph.files.findIndex((f) => f.path === file);
    return graph.importSites?.find((s) => s.file === index && s.specifier === specifier)?.line ?? 1;
  };
  const list: Finding[] = [];
  for (const c of graph.cycles.map((c) => c.map((i) => graph.files[i]!.path).sort())) {
    const text =
      c.length === 1
        ? `${c[0]} imports itself`
        : `import cycle: ${c.slice(0, 5).join(" → ")}${c.length > 5 ? ` … (${c.length} files)` : ` → ${c[0]}`}`;
    list.push({ kind: "cycle", severity: "error", path: c[0]!, line: 1, message: text });
  }
  for (const u of graph.diagnostics.unresolved) {
    if (!u.code.startsWith("UNRESOLVED_")) continue;
    const file = graph.files[u.file]!.path;
    list.push({
      kind: "unresolved",
      severity: "error",
      path: file,
      line: lineOf(file, u.specifier),
      message: `import "${u.specifier}" does not resolve (${u.code})`,
    });
  }
  return list;
}

const fromFlag = (f: HealthFlag): Finding => ({
  kind: f.kind,
  severity: f.severity,
  path: f.files[0]!,
  line: f.line ?? 1,
  message: f.message,
  fix: f.fix,
});

export async function check(
  root: string,
  options: { base?: string; format: "text" | "json" | "github"; maxFindings: number },
  out: Output,
): Promise<number> {
  const graph = await analyzeRoot(root);
  let list: Finding[];
  if (options.base) {
    const base = await loadBase(root, options.base);
    try {
      list = healthFlags(base.graph, graph, await duplicatesSince(base, root, graph)).map(fromFlag);
    } finally {
      base.cleanup?.();
    }
  } else list = findings(graph);
  // Only errors fail the check; warnings and notes are shown.
  const errors = list.filter((f) => f.severity === "error").length;
  const over = errors > options.maxFindings;
  if (options.format === "json")
    out.line(JSON.stringify({ base: options.base ?? null, findings: list }, null, 2));
  else if (options.format === "github") {
    const escape = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
    const level = { error: "error", warning: "warning", info: "notice" } as const;
    for (const f of list)
      out.line(
        `::${level[f.severity]} file=${escape(f.path)},line=${f.line},title=RepoMind ${f.kind}::${escape(f.fix ? `${f.message}\n${f.fix}` : f.message)}`,
      );
  } else {
    const scope = options.base ? ` introduced since ${options.base}` : "";
    if (list.length === 0)
      out.line(
        `${out.style("green", "✓")} ${options.base ? "No new problems" : "No import cycles or broken imports"}${scope}.`,
      );
    else {
      out.line(`${list.length} finding${list.length === 1 ? "" : "s"}${scope}:`);
      const color = { error: "red", warning: "yellow", info: "dim" } as const;
      const width = Math.max(...list.map((f) => f.kind.length));
      for (const f of list) {
        out.line(`  ${out.style(color[f.severity], f.kind.padEnd(width))} ${f.path}:${f.line}  ${f.message}`);
        if (f.fix) out.line(out.style("dim", `  ${" ".repeat(width)} Fix: ${f.fix}`));
      }
    }
  }
  return over ? EXIT.findings : EXIT.ok;
}

// ── live ───────────────────────────────────────────────────────────────────────

const count = (n: number, one: string) => `${n.toLocaleString("en-US")} ${n === 1 ? one : `${one}s`}`;

/** One line per structural update: "+2 files · +3 imports · 1 new cycle". */
export function updateLine(u: UpdateRecord): string {
  const d = u.diff;
  const parts: string[] = [];
  const pm = (label: string, add: number, remove: number) => {
    if (add || remove)
      parts.push(`${label} ${add ? `+${add}` : ""}${add && remove ? " " : ""}${remove ? `-${remove}` : ""}`);
  };
  pm("files", d.files.added.length, d.files.removed.length);
  if (d.files.changed.length) parts.push(`${d.files.changed.length} changed`);
  pm("imports", d.edges.added.length, d.edges.removed.length);
  pm("packages", d.packages.added.length, d.packages.removed.length);
  if (d.cycles.introduced.length)
    parts.push(`${d.cycles.introduced.length} NEW CYCLE${d.cycles.introduced.length === 1 ? "" : "S"}`);
  if (d.cycles.resolved.length) parts.push(`${d.cycles.resolved.length} cycle resolved`);
  if (d.unresolved.added.length)
    parts.push(`${d.unresolved.added.length} BROKEN IMPORT${d.unresolved.added.length === 1 ? "" : "S"}`);
  if (d.unresolved.removed.length) parts.push(`${d.unresolved.removed.length} fixed`);
  return `${u.at.slice(11, 19)}  ${parts.join(" · ") || "structure changed"}  (${u.scope}, ${Math.round(u.ms)} ms)`;
}

/**
 * The live map's static build: `dist/app` next to the bundled CLI, or the workspace's
 * `packages/app/dist` when running from source. Null when it hasn't been built.
 */
export function findAppDir(): string | null {
  const here = path.dirname(fileURLToPath(import.meta.url));
  for (const dir of [path.join(here, "app"), path.resolve(here, "../../app/dist")])
    if (existsSync(path.join(dir, "index.html"))) return dir;
  return null;
}

export async function live(
  root: string,
  options: { port: number; open?: boolean; editor?: Editor },
  out: Output,
): Promise<number> {
  out.note(`Analyzing ${root} …`);
  // Agents without hooks still get sessions: edits after 5 idle minutes start a new one.
  const host = await LiveHost.start({ root, inferSessionsIdleMs: 5 * 60_000 });
  const appDir = findAppDir();
  const serve = { ...(appDir ? { appDir } : {}), ...(options.editor ? { editor: options.editor } : {}) };
  let server;
  try {
    server = await startServer(host, { port: options.port, ...serve });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE" || options.port === 0) throw error;
    out.note(`Port ${options.port} is busy; using a free one.`);
    server = await startServer(host, { port: 0, ...serve });
  }
  const g = host.graph;
  out.line(`${out.style("bold", "RepoMind live")} · ${root}`);
  out.line(
    `  ${count(g.files.length, "file")} · ${count(g.edges.length, "import")} · ${count(g.cycles.length, "cycle")} · watching for changes`,
  );
  if (appDir) out.line(`  Map ${out.style("bold", `${server.url}/?token=${server.token}`)}`);
  out.line(`  API ${server.url}  (token in ${STATE_DIR}/live.json)`);
  out.line(`  Agents: claude mcp add repomind -- npx -y repomind mcp`);
  out.line(out.style("dim", appDir ? "  Ctrl-C to stop." : "  The map isn't built in this copy (API only). Ctrl-C to stop."));
  if (options.open && appDir && !(await openBrowser(`${server.url}/?token=${server.token}`)))
    out.note("Couldn't open a browser; open the Map link above yourself.");
  host.on("update", (u) => {
    const text = updateLine(u);
    const bad = u.diff.cycles.introduced.length > 0 || u.diff.unresolved.added.length > 0;
    out.line(bad ? out.style("yellow", text) : text);
  });
  host.on("flag", (f: Flag) => {
    const color = { error: "red", warning: "yellow", info: "dim" } as const;
    out.line(out.style(color[f.severity], `${f.at.slice(11, 19)}  ${f.severity.toUpperCase()} ${f.message}`));
  });
  host.on("session", (s) =>
    out.line(
      out.style(
        "cyan",
        `${new Date().toISOString().slice(11, 19)}  session ${s.endedAt ? "ended" : "started"}: ${s.agent}${s.label ? ` (${s.label})` : ""}`,
      ),
    ),
  );
  host.on("error", (e) => out.note(`watcher error, rebuilt the graph: ${e.message}`));
  await new Promise<void>((resolve) => {
    process.once("SIGINT", resolve);
    process.once("SIGTERM", resolve);
  });
  await server.close();
  await host.close();
  return EXIT.ok;
}
