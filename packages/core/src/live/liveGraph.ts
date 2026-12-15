import path from "node:path";
import {
  analyzeWith,
  stampOf,
  type AnalysisState,
  type AnalyzeOptions,
  type AnalyzeResult,
} from "../analyze";
import { CONFIG_FILE_NAMES, loadConfig } from "../config/loadConfig";
import { Discoverer, type DiscoveryResult } from "../discovery/discover";
import { createParseCache } from "../extract/cache";
import { diffGraphs, emptyGraphDiff, type GraphDiff } from "../graph/diff";
import type { RepoGraph } from "../graph/types";
import { HOSTED_LIMITS, LOCAL_LIMITS } from "../limits";

export type LiveGraphOptions = Omit<AnalyzeOptions, "cache" | "signal" | "onProgress">;

/**
 * One update's result. `scope` says how much had to be redone:
 * - `edits`: only changed files were parsed; discovery was patched; imports resolved from cache;
 * - `files`: files or folders were added or removed, so the project context was rebuilt;
 * - `full`: a config or ignore file changed (or a patch wasn't safe), so the tree was walked again.
 * Parse results are reused in every scope.
 */
export interface LiveUpdate extends AnalyzeResult {
  scope: "edits" | "files" | "full";
  /** Wall time of the update, including the diff. */
  ms: number;
  /** What changed since the previous graph (RM-1803); `null` for the initial analysis. */
  diff: GraphDiff | null;
}

export interface LiveGraph {
  /** The current graph. */
  readonly graph: RepoGraph;
  /** The result of the last analysis (initial or update). */
  readonly last: LiveUpdate;
  /**
   * Brings the graph up to date after these paths changed: files or folders, added, edited,
   * removed or renamed (pass both the old and the new path). Absolute paths and paths relative to
   * the root both work; paths outside the root are ignored. Calls run one at a time, in order.
   */
  update(paths: Iterable<string>): Promise<LiveUpdate>;
  /** Re-reads everything (still reusing parse results for unchanged files). */
  rebuild(): Promise<LiveUpdate>;
  /**
   * True when the graph already reflects these paths as they are on disk now, judged by file
   * stamps alone (no parsing): unchanged parsed files, and missing paths the graph doesn't have.
   * False means "not sure": call `update(paths)`. Lets callers skip needless updates.
   */
  isCurrent(paths: Iterable<string>): boolean;
}

/** Files whose content shapes discovery, the project context, or entry points. */
const STRUCTURAL_NAMES: ReadonlySet<string> = new Set([
  "package.json",
  "pnpm-workspace.yaml",
  ".gitignore",
  ".gitattributes",
  "index.html",
  ...CONFIG_FILE_NAMES,
]);

function isStructuralName(rel: string): boolean {
  const name = rel.slice(rel.lastIndexOf("/") + 1);
  return STRUCTURAL_NAMES.has(name) || /^tsconfig.*\.json$/.test(name) || name === "jsconfig.json";
}

function samePaths(a: DiscoveryResult, b: DiscoveryResult): boolean {
  if (
    a.files.length !== b.files.length ||
    a.dirs.size !== b.dirs.size ||
    a.skipped.length !== b.skipped.length
  )
    return false;
  for (let i = 0; i < a.files.length; i++) if (a.files[i]!.path !== b.files[i]!.path) return false;
  for (let i = 0; i < a.skipped.length; i++) if (a.skipped[i]!.path !== b.skipped[i]!.path) return false;
  for (const d of a.dirs) if (!b.dirs.has(d)) return false;
  return true;
}

/**
 * An always-current graph of one folder (RM-1802, 04 §3.11). The first analysis is a normal one;
 * after that, `update(paths)` re-parses only what changed, patches discovery instead of walking
 * the tree, and reuses import resolution while the project's structure is unchanged. Every
 * update returns exactly the graph a fresh `analyze()` would.
 */
export async function createLiveGraph(options: LiveGraphOptions): Promise<LiveGraph> {
  const root = path.resolve(options.root);
  const mode = options.mode ?? "local";
  const limits = { ...(mode === "hosted" ? HOSTED_LIMITS : LOCAL_LIMITS), ...options.limits };
  const cache = createParseCache();
  let discoverer: Discoverer;
  let state: AnalysisState;
  let last: LiveUpdate;

  const toRelative = (p: string): string | null => {
    const rel = path.relative(root, path.resolve(root, p)).split(path.sep).join("/");
    if (rel.startsWith("../") || rel === ".." || path.isAbsolute(rel)) return null;
    return rel === "." ? "" : rel.replace(/\/+$/, "");
  };

  let initial = true;
  function finish(result: AnalyzeResult, scope: LiveUpdate["scope"], t: number): LiveUpdate {
    const diff = initial ? null : diffGraphs(last.graph, result.graph);
    initial = false;
    last = { ...result, scope, diff, ms: performance.now() - t };
    return last;
  }

  async function full(): Promise<LiveUpdate> {
    const t = performance.now();
    const config = options.config ? { config: options.config, diagnostics: [] } : await loadConfig(root);
    const exclude = config.config.analysis?.exclude;
    discoverer = new Discoverer({
      root,
      maxFiles: limits.maxFiles,
      respectGitignore: options.respectGitignore ?? mode === "local",
      ...(exclude ? { exclude } : {}),
    });
    const discovered = await discoverer.walkAll();
    const out = await analyzeWith({ ...options, root, cache }, { discovered, config });
    state = out.state;
    return finish(out.result, "full", t);
  }

  async function incremental(paths: Iterable<string>): Promise<LiveUpdate> {
    const rels = new Set<string>();
    for (const p of paths) {
      const rel = toRelative(p);
      if (rel !== null) rels.add(rel);
    }
    // Nothing under the root changed: the same graph, an empty diff.
    if (rels.size === 0) return { ...last, diff: emptyGraphDiff(), ms: 0 };
    if (rels.has("")) return full();
    cache.invalidate(rels);

    const read = new Set(state.ctx.readPaths());
    if ([...rels].some((r) => isStructuralName(r) || read.has(r))) return full();

    const t = performance.now();
    const patched = await discoverer.patch(rels);
    if (!patched) return full();
    const unchanged = samePaths(patched, state.discovered);
    const out = await analyzeWith(
      { ...options, root, cache },
      {
        discovered: patched,
        config: state.config,
        ...(unchanged ? { ctx: state.ctx, resolver: state.resolver, resolved: state.resolved } : {}),
      },
    );
    state = out.state;
    return finish(out.result, unchanged ? "edits" : "files", t);
  }

  // Updates run strictly in order; a failed update doesn't block the next one.
  let queue: Promise<unknown> = Promise.resolve();
  const enqueue = (fn: () => Promise<LiveUpdate>): Promise<LiveUpdate> => {
    const run = queue.then(fn, fn);
    queue = run.catch(() => undefined);
    return run;
  };

  let graphPaths: { graph: RepoGraph; set: Set<string> } | undefined;
  await full();
  return {
    get graph() {
      return last.graph;
    },
    get last() {
      return last;
    },
    update: (paths) => enqueue(() => incremental([...paths])),
    rebuild: () => enqueue(full),
    isCurrent(paths) {
      const graph = last.graph;
      if (graphPaths?.graph !== graph) graphPaths = { graph, set: new Set(graph.files.map((f) => f.path)) };
      const known = graphPaths.set;
      for (const p of paths) {
        const rel = toRelative(p);
        if (rel === null) continue;
        if (rel === "") return false;
        const stamp = stampOf(path.join(root, rel));
        if (!stamp) {
          if (known.has(rel)) return false;
          const prefix = `${rel}/`;
          if (graph.files.some((f) => f.path.startsWith(prefix))) return false;
          continue;
        }
        if (!known.has(rel) || !cache.has(rel, stamp)) return false;
      }
      return true;
    },
  };
}
