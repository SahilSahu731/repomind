import { availableParallelism } from "node:os";
import { statSync } from "node:fs";
import { type FileStamp, type ParseCache } from "./extract/cache";
import path from "node:path";
import { findCycles } from "./algorithms/scc";
import { findEntryPoints } from "./algorithms/entryPoints";
import { classify, isParseable, languageOf } from "./classify";
import { loadConfig, type ConfigDiagnostic, type RepoMindConfig } from "./config/loadConfig";
import { discoverFiles, type DiscoveryResult } from "./discovery/discover";
import type { Extracted } from "./extract/extractJs";

import { parseAll } from "./extract/pool";
import {
  DIAGNOSTICS_LIST_CAP,
  ENGINE_COMPAT,
  EdgeFlags,
  FileFlags,
  GRAPH_FORMAT,
  GRAPH_VERSION,
  type DiagnosticCode,
  type Diagnostics,
  type EntryPoint,
  type FileEdge,
  type FileNode,
  type GraphSource,
  type ImportSite,
  type LanguageId,
  type PackageEdge,
  type PackageNode,
  type RepoGraph,
} from "./graph/types";
import { HOSTED_LIMITS, LOCAL_LIMITS, type Limits } from "./limits";
import { basename, compareBytes } from "./paths";
import { buildProjectContext, type ProjectContext } from "./project/context";
import { Resolver } from "./resolve/resolver";
import { ENGINE_VERSION } from "./version";

export interface AnalyzeOptions {
  /** Absolute path of the folder to analyze. */
  root: string;
  /** "local" adds importSites; default "local". */
  mode?: "hosted" | "local";
  /** Parsed .repomind.yml; auto-loaded from root if omitted. */
  config?: RepoMindConfig;
  limits?: Partial<Limits>;
  source?: Omit<GraphSource, "analyzedAt" | "kind">;
  /** Parse workers; default max(1, availableParallelism() - 1). */
  concurrency?: number;
  signal?: AbortSignal;
  /** Called on every step change and periodically during parsing. */
  onProgress?: (p: Progress) => void;
  /**
   * Apply `.gitignore` files. Default: true in local mode, false in hosted
   * mode, because a GitHub tarball only contains tracked files (05 §3.2).
   */
  respectGitignore?: boolean;
  /** Overrides `source.analyzedAt` (for reproducible output in tests). */
  now?: () => Date;
  /**
   * Parse results from earlier analyses of the same root (RM-1801). Unchanged files are not
   * parsed again; the graph is identical either way. The cache is updated in place.
   */
  cache?: ParseCache;
}

export interface Progress {
  step: "discovering" | "parsing" | "resolving" | "building";
  done: number;
  total: number;
}

export interface AnalyzeResult {
  graph: RepoGraph;
  timings: Record<Progress["step"], number>;
  configDiagnostics: ConfigDiagnostic[];
  /** Source files parsed in this run, and files whose cached result was reused (always 0 without a cache). */
  parse: { parsed: number; reused: number };
}

/** Size and nanosecond times, or null when the file can't be read (it vanished). */
/** @internal A file's change stamp, or null when it doesn't exist (or isn't readable). */
export function stampOf(abs: string): FileStamp | null {
  try {
    const st = statSync(abs, { bigint: true });
    return { size: st.size, mtimeNs: st.mtimeNs, ctimeNs: st.ctimeNs };
  } catch {
    return null;
  }
}

/** Thrown when an analysis is aborted or exceeds `limits.timeoutMs`. */
export class AnalysisAbortedError extends Error {
  override readonly name = "AnalysisAbortedError";
}

const TYPE_ONLY_MASK = ~EdgeFlags.TYPE_ONLY;

/** Merges import flags for a (from, to) pair: OR the kinds; TYPE_ONLY survives only if every import was type-only (05 §3.7). */
function mergeFlags(existing: number | undefined, next: number): number {
  if (existing === undefined) return next;
  const typeOnly = existing & next & EdgeFlags.TYPE_ONLY;
  return ((existing | next) & TYPE_ONLY_MASK) | typeOnly;
}

/**
 * @internal What the live graph (RM-1802) hands from one analysis to the next. Each part is
 * reused only when the caller knows it is still valid:
 * - `discovered`: the file list, already patched for the changes;
 * - `config`: `.repomind.yml` as loaded last time (it didn't change);
 * - `ctx` and `resolver`: valid while the file set, the folders and every file the context read
 *   are unchanged. The resolver keeps its resolution cache, so unchanged imports resolve from it.
 */
export interface AnalysisReuse {
  discovered?: DiscoveryResult;
  config?: { config: RepoMindConfig; diagnostics: ConfigDiagnostic[] };
  ctx?: ProjectContext;
  resolver?: Resolver;
  /** Used only together with `ctx` and `resolver`. */
  resolved?: ResolvedByFile;
}

/** One resolved import site. Shared between analyses: never mutated. */
interface Resolved {
  from: string;
  specifier: string;
  flags: number;
  line: number;
  column: number;
  target?: string;
  pkg?: { name: string; kind: PackageNode["kind"] };
  code?: DiagnosticCode;
}

/**
 * Resolutions per file, keyed by the file's parsed import list. While the resolver is reused
 * (same context), an identical import list resolves to the same targets.
 */
type ResolvedByFile = Map<string, { imports: Extracted["imports"]; resolved: Resolved[] }>;

/** @internal The state an analysis leaves behind for the next one. */
export interface AnalysisState {
  discovered: DiscoveryResult;
  config: { config: RepoMindConfig; diagnostics: ConfigDiagnostic[] };
  ctx: ProjectContext;
  resolver: Resolver;
  resolved: ResolvedByFile;
}

/** Analyzes a folder of JS/TS code into a RepoMind graph (05 §3.1). Pure apart from reading files. */
export async function analyze(options: AnalyzeOptions): Promise<AnalyzeResult> {
  return (await analyzeWith(options)).result;
}

/** @internal `analyze()` that can reuse earlier work and returns its state (RM-1802). */
export async function analyzeWith(
  options: AnalyzeOptions,
  reuse: AnalysisReuse = {},
): Promise<{ result: AnalyzeResult; state: AnalysisState }> {
  const root = path.resolve(options.root);
  const mode = options.mode ?? "local";
  const limits: Limits = { ...(mode === "hosted" ? HOSTED_LIMITS : LOCAL_LIMITS), ...options.limits };
  const requested = options.concurrency;
  const concurrency =
    requested !== undefined && Number.isFinite(requested) && requested >= 1
      ? Math.floor(requested)
      : Math.max(1, availableParallelism() - 1);
  const timings: AnalyzeResult["timings"] = { discovering: 0, parsing: 0, resolving: 0, building: 0 };
  const progress = options.onProgress ?? (() => undefined);

  const controller = new AbortController();
  const onAbort = (): void => controller.abort(options.signal?.reason);
  options.signal?.addEventListener("abort", onAbort, { once: true });
  if (options.signal?.aborted) controller.abort(options.signal.reason);
  const timer =
    limits.timeoutMs > 0
      ? setTimeout(
          () => controller.abort(new AnalysisAbortedError(`Analysis exceeded ${limits.timeoutMs} ms`)),
          limits.timeoutMs,
        )
      : undefined;
  const signal = controller.signal;

  try {
    // Config.
    let configDiagnostics: ConfigDiagnostic[] = [];
    let config = options.config;
    if (!config) ({ config, diagnostics: configDiagnostics } = reuse.config ?? (await loadConfig(root)));
    const analysis = config.analysis ?? {};

    // 1. Discovery.
    let t = performance.now();
    progress({ step: "discovering", done: 0, total: 0 });
    const discovered =
      reuse.discovered ??
      (await discoverFiles({
        root,
        maxFiles: limits.maxFiles,
        signal,
        respectGitignore: options.respectGitignore ?? mode === "local",
        ...(analysis.exclude ? { exclude: analysis.exclude } : {}),
      }));
    timings.discovering = performance.now() - t;
    const totals: Partial<Record<DiagnosticCode, number>> = {};
    const count = (code: DiagnosticCode, n = 1): void => {
      totals[code] = (totals[code] ?? 0) + n;
    };
    const skipped: Diagnostics["skipped"] = [...discovered.skipped];
    for (const s of discovered.skipped) count(s.code);
    if (configDiagnostics.length > 0) count("CONFIG_INVALID", configDiagnostics.length);
    let truncated = discovered.truncated;
    if (discovered.truncated) count("LIMIT_FILES");

    const allPaths = discovered.files.map((f) => f.path);
    const ctx = reuse.ctx ?? buildProjectContext({ root, files: allPaths, dirs: discovered.dirs, analysis });

    // 2. Parsing.
    t = performance.now();
    const parseCandidates = discovered.files.filter((f) => isParseable(f.path) && !f.binary);
    const parsedCount = Math.min(parseCandidates.length, limits.maxSourceFiles);
    if (parseCandidates.length > parsedCount) {
      truncated = true;
      count("LIMIT_SOURCE_FILES", parseCandidates.length - parsedCount);
    }
    progress({ step: "parsing", done: 0, total: parsedCount });
    const jobs = parseCandidates
      .slice(0, parsedCount)
      .map((f, index) => ({ index, abs: path.join(root, f.path), rel: f.path }));
    const extractOptions = {
      maxParseBytes: limits.maxParseBytes,
      maxImportsPerFile: limits.maxImportsPerFile,
    };
    const cache = options.cache;
    cache?.useLimits(extractOptions);
    const extractedByPath = new Map<string, Extracted>();
    const stamps = new Map<string, FileStamp | null>();
    let toParse = jobs;
    if (cache) {
      toParse = [];
      for (const job of jobs) {
        const stamp = stampOf(job.abs);
        stamps.set(job.rel, stamp);
        const hit = cache.lookup(job.rel, stamp);
        if (hit) extractedByPath.set(job.rel, hit);
        else toParse.push(job);
      }
    }
    const reused = jobs.length - toParse.length;
    const extracted = await parseAll(toParse, {
      ...extractOptions,
      concurrency,
      signal,
      onProgress: (done) => progress({ step: "parsing", done: reused + done, total: parsedCount }),
    });
    timings.parsing = performance.now() - t;
    signal.throwIfAborted();
    toParse.forEach((job, i) => {
      extractedByPath.set(job.rel, extracted[i]!);
      cache?.store(job.rel, stamps.get(job.rel) ?? null, extracted[i]!);
    });
    cache?.retain(new Set(jobs.map((j) => j.rel)));
    const discoveredByPath = new Map(discovered.files.map((f) => [f.path, f]));

    // 3. Resolution.
    t = performance.now();
    const resolver = reuse.ctx && reuse.resolver ? reuse.resolver : new Resolver(ctx);
    for (const d of ctx.diagnostics) count(d.code);
    const codePaths = parseCandidates
      .map((f) => f.path)
      .filter((p) => extractedByPath.get(p)?.binary !== true);
    const resolvedImports: Resolved[] = [];
    const assetTargets = new Set<string>();
    const codeSet = new Set(codePaths);
    let resolvedDone = 0;
    const previous = reuse.ctx && reuse.resolver ? reuse.resolved : undefined;
    const resolvedByFile: ResolvedByFile = new Map();
    for (const from of codePaths) {
      const ex = extractedByPath.get(from);
      if (!ex) continue;
      let entry = previous?.get(from);
      if (entry?.imports !== ex.imports) {
        const resolved: Resolved[] = [];
        for (const imp of ex.imports) {
          const r = resolver.resolve(imp.specifier, from);
          const base = {
            from,
            specifier: imp.specifier,
            flags: imp.flags,
            line: imp.line,
            column: imp.column,
          };
          if (r.kind === "file") resolved.push({ ...base, target: r.path });
          else if (r.kind === "package") resolved.push({ ...base, pkg: { name: r.name, kind: r.pkgKind } });
          else resolved.push({ ...base, code: r.code });
        }
        entry = { imports: ex.imports, resolved };
      }
      resolvedByFile.set(from, entry);
      for (const r of entry.resolved) {
        if (r.target !== undefined && !codeSet.has(r.target)) assetTargets.add(r.target);
        resolvedImports.push(r);
      }
      if (++resolvedDone % 1000 === 0) {
        signal.throwIfAborted();
        progress({ step: "resolving", done: resolvedDone, total: codePaths.length });
      }
    }
    progress({ step: "resolving", done: codePaths.length, total: codePaths.length });
    timings.resolving = performance.now() - t;

    // 4. Building.
    t = performance.now();
    progress({ step: "building", done: 0, total: 1 });
    const nodePaths = [...codePaths, ...assetTargets].sort(compareBytes);
    const indexOf = new Map(nodePaths.map((p, i) => [p, i]));
    const files: FileNode[] = nodePaths.map((p) => {
      const ex = extractedByPath.get(p);
      const asset = !codeSet.has(p);
      const project = ctx.projectOf(p);
      const kind = classify({
        path: p,
        projectDir: project.dir,
        linguistGenerated: discoveredByPath.get(p)?.generated ?? false,
        generatedHeader: ex?.generatedHeader ?? false,
        asset,
      });
      let flags = 0;
      if (ex?.parseError) flags |= FileFlags.PARSE_ERROR;
      if (ex?.tooLarge) flags |= FileFlags.TOO_LARGE;
      let bytes = ex?.bytes ?? 0;
      if (!ex) {
        try {
          bytes = statSync(path.join(root, p)).size;
        } catch {
          bytes = 0;
        }
      }
      const lang: LanguageId = asset
        ? languageOf(p) === "json" || languageOf(p) === "css"
          ? languageOf(p)
          : "asset"
        : languageOf(p);
      const node: FileNode = { path: p, lang, kind, loc: ex && !ex.tooLarge ? ex.loc : 0, bytes, flags };
      if (project.workspace !== undefined) node.workspace = project.workspace;
      return node;
    });

    // Per-file diagnostics.
    for (const p of codePaths) {
      const ex = extractedByPath.get(p);
      if (!ex) continue;
      if (ex.parseError) count("PARSE_ERROR");
      if (ex.tooLarge) {
        count("FILE_TOO_LARGE");
        skipped.push({ path: p, code: "FILE_TOO_LARGE" });
      }
      if (ex.importsCapped) {
        count("LIMIT_IMPORTS");
        truncated = true;
      }
    }
    for (const f of parseCandidates) {
      if (extractedByPath.get(f.path)?.binary) {
        count("BINARY");
        skipped.push({ path: f.path, code: "BINARY" });
      }
    }
    for (const f of discovered.files) {
      if (f.binary && !assetTargets.has(f.path)) {
        count("BINARY");
        skipped.push({ path: f.path, code: "BINARY" });
      }
    }

    // Edges.
    const edgeFlags = new Map<number, number>();
    const pkgFlags = new Map<string, number>();
    const packagesByName = new Map<string, PackageNode["kind"]>();
    const unresolved: Array<{ file: number; specifier: string; code: DiagnosticCode }> = [];
    const n = files.length;
    for (const r of resolvedImports) {
      const from = indexOf.get(r.from)!;
      if (r.target !== undefined) {
        const key = from * n + indexOf.get(r.target)!;
        edgeFlags.set(key, mergeFlags(edgeFlags.get(key), r.flags));
      } else if (r.pkg) {
        if (!packagesByName.has(r.pkg.name)) packagesByName.set(r.pkg.name, r.pkg.kind);
        const key = `${from}\0${r.pkg.name}`;
        pkgFlags.set(key, mergeFlags(pkgFlags.get(key), r.flags));
      } else if (r.code) {
        unresolved.push({ file: from, specifier: r.specifier, code: r.code });
        count(r.code);
      }
    }
    for (const p of codePaths) {
      for (const problem of extractedByPath.get(p)?.problems ?? []) {
        unresolved.push({ file: indexOf.get(p)!, specifier: problem.text, code: problem.code });
        count(problem.code);
      }
    }
    const edges: FileEdge[] = [...edgeFlags].map(
      ([key, flags]) => [Math.floor(key / n), key % n, flags] as FileEdge,
    );
    edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const packageNames = [...packagesByName.keys()].sort(compareBytes);
    const packageIndex = new Map(packageNames.map((name, i) => [name, i]));
    const packages: PackageNode[] = packageNames.map((name) => ({ name, kind: packagesByName.get(name)! }));
    const packageEdges: PackageEdge[] = [...pkgFlags].map(([key, flags]) => {
      const sep = key.indexOf("\0");
      return [Number(key.slice(0, sep)), packageIndex.get(key.slice(sep + 1))!, flags] as PackageEdge;
    });
    packageEdges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);

    // Metrics.
    const fanIn = new Uint32Array(n);
    const fanOut = new Uint32Array(n);
    const selfImport = new Uint8Array(n);
    for (const [from, to] of edges) {
      if (from !== to) {
        fanIn[to]!++;
        fanOut[from]!++;
      } else selfImport[from] = 1;
    }
    for (const [from] of packageEdges) fanOut[from]!++;
    const cycles = findCycles(n, edges);
    const entryReasons = findEntryPoints({ ctx, resolver, files, indexOf, fanIn });
    const entryPoints: EntryPoint[] = [...entryReasons.keys()]
      .sort((a, b) => a - b)
      .map((file) => ({ file, reasons: [...entryReasons.get(file)!].sort(compareBytes) }));
    for (const e of entryPoints) files[e.file]!.flags |= FileFlags.ENTRY;
    files.forEach((f, i) => {
      const ex = extractedByPath.get(f.path);
      if (ex?.onlyReexports && /^index\.[^/]+$/.test(basename(f.path))) f.flags |= FileFlags.BARREL;
      if (
        f.kind === "source" &&
        fanIn[i] === 0 &&
        fanOut[i] === 0 &&
        !selfImport[i] &&
        !(f.flags & FileFlags.ENTRY)
      )
        f.flags |= FileFlags.ORPHAN;
    });

    // Diagnostics: sorted, capped lists with full totals.
    unresolved.sort(
      (a, b) => a.file - b.file || compareBytes(a.specifier, b.specifier) || compareBytes(a.code, b.code),
    );
    skipped.sort((a, b) => compareBytes(a.path, b.path) || compareBytes(a.code, b.code));
    const diagnostics: Diagnostics = {
      unresolved: unresolved.slice(0, DIAGNOSTICS_LIST_CAP),
      skipped: skipped.slice(0, DIAGNOSTICS_LIST_CAP),
      totals: Object.fromEntries(Object.entries(totals).sort(([a], [b]) => compareBytes(a, b))),
    };

    const languages: Partial<Record<LanguageId, number>> = {};
    for (const f of files) languages[f.lang] = (languages[f.lang] ?? 0) + 1;
    const source: GraphSource = {
      kind: options.source?.owner ? "github" : "local",
      ...options.source,
      analyzedAt: (options.now?.() ?? new Date()).toISOString(),
    };
    const graph: RepoGraph = {
      format: GRAPH_FORMAT,
      version: GRAPH_VERSION,
      engine: { name: "@repomind/core", version: ENGINE_VERSION, compat: ENGINE_COMPAT },
      source,
      summary: {
        files: n,
        sourceFiles: files.filter((f) => f.kind === "source").length,
        edges: edges.length,
        packages: packages.length,
        cycles: cycles.length,
        entryPoints: entryPoints.length,
        loc: files.reduce((sum, f) => sum + f.loc, 0),
        languages: Object.fromEntries(Object.entries(languages).sort(([a], [b]) => compareBytes(a, b))),
        frameworks: ctx.frameworks,
        truncated,
      },
      files,
      packages,
      edges,
      packageEdges,
      workspaces: ctx.workspaces,
      entryPoints,
      cycles,
      diagnostics,
    };
    if (mode === "local") {
      const sites: ImportSite[] = resolvedImports.map((r) => {
        const site: ImportSite = {
          file: indexOf.get(r.from)!,
          line: r.line,
          column: r.column,
          specifier: r.specifier,
          flags: r.flags,
        };
        if (r.target !== undefined) site.to = indexOf.get(r.target)!;
        if (r.pkg) site.pkg = packageIndex.get(r.pkg.name)!;
        return site;
      });
      sites.sort((a, b) => a.file - b.file || a.line - b.line || a.column - b.column);
      graph.importSites = sites;
    }
    timings.building = performance.now() - t;
    progress({ step: "building", done: 1, total: 1 });
    return {
      result: { graph, timings, configDiagnostics, parse: { parsed: toParse.length, reused } },
      state: {
        discovered,
        config: { config, diagnostics: configDiagnostics },
        ctx,
        resolver,
        resolved: resolvedByFile,
      },
    };
  } catch (error) {
    if (signal.aborted) {
      const reason: unknown = signal.reason;
      throw reason instanceof AnalysisAbortedError
        ? reason
        : new AnalysisAbortedError("Analysis aborted", { cause: reason });
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
    options.signal?.removeEventListener("abort", onAbort);
  }
}
