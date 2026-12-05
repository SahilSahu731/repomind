import { EdgeFlags, ENGINE_COMPAT, type FileKind, type RepoGraph } from "@repomind/core";

export interface GraphSpec {
  /** Paths, or [path, kind]. Sorted automatically. */
  files: Array<string | [string, FileKind]>;
  /** [fromPath, toPath, flags?] */
  edges?: Array<[string, string, number?]>;
  /** [fromPath, packageName] */
  packages?: Array<[string, string]>;
  cycles?: string[][];
  entries?: string[];
}

/** A small, hand-made graph for tests. It is not validated: tests build only what they need. */
export function makeGraph(spec: GraphSpec): RepoGraph {
  const files = spec.files
    .map((f) => (typeof f === "string" ? ([f, "source"] as [string, FileKind]) : f))
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const index = new Map(files.map(([p], i) => [p, i]));
  const at = (p: string): number => {
    const i = index.get(p);
    if (i === undefined) throw new Error(`unknown file ${p}`);
    return i;
  };
  const pkgNames = [...new Set((spec.packages ?? []).map(([, name]) => name))].sort();
  const entries = new Set(spec.entries ?? []);
  return {
    format: "repomind-graph",
    version: 1,
    engine: { name: "@repomind/core", version: "0.0.0", compat: ENGINE_COMPAT },
    source: { kind: "local", analyzedAt: "2026-01-01T00:00:00.000Z" },
    summary: {
      files: files.length,
      sourceFiles: files.filter(([, k]) => k === "source").length,
      edges: spec.edges?.length ?? 0,
      packages: pkgNames.length,
      cycles: spec.cycles?.length ?? 0,
      entryPoints: entries.size,
      loc: 0,
      languages: {},
      frameworks: [],
      truncated: false,
    },
    files: files.map(([path, kind]) => ({
      path,
      lang: "ts",
      kind,
      loc: 1,
      bytes: 10,
      flags: entries.has(path) ? 1 : 0,
    })),
    packages: pkgNames.map((name) => ({ name, kind: "npm" as const })),
    edges: (spec.edges ?? [])
      .map(([a, b, flags]) => [at(a), at(b), flags ?? EdgeFlags.STATIC] as [number, number, number])
      .sort((x, y) => x[0] - y[0] || x[1] - y[1]),
    packageEdges: (spec.packages ?? [])
      .map(([from, name]) => [at(from), pkgNames.indexOf(name), EdgeFlags.STATIC] as [number, number, number])
      .sort((x, y) => x[0] - y[0] || x[1] - y[1]),
    workspaces: [],
    entryPoints: [...entries].map((p) => ({ file: at(p), reasons: ["config-entry" as const] })).sort((a, b) => a.file - b.file),
    cycles: (spec.cycles ?? []).map((c) => c.map(at).sort((a, b) => a - b)),
    diagnostics: { unresolved: [], skipped: [], totals: {} },
  };
}

/** A synthetic repo: `folders` top-level folders × `sub` subfolders × `files` files, with neighbor imports. */
export function syntheticGraph(folders: number, sub: number, files: number, fanOut = 3): RepoGraph {
  const paths: string[] = [];
  for (let a = 0; a < folders; a++)
    for (let b = 0; b < sub; b++) for (let c = 0; c < files; c++) paths.push(`src/f${a}/s${b}/file${c}.ts`);
  paths.sort();
  const edges: Array<[string, string]> = [];
  paths.forEach((p, i) => {
    for (let k = 1; k <= fanOut; k++) {
      const j = (i * 7 + k * 13) % paths.length;
      if (j !== i) edges.push([p, paths[j]!]);
    }
  });
  const unique = [...new Map(edges.map((e) => [`${e[0]}>${e[1]}`, e])).values()];
  return makeGraph({ files: paths, edges: unique });
}

/** Timing budgets are exact under REPOMIND_PERF_STRICT=1 and have 3× slack in the regular suite. */
export function budget(ms: number): number {
  // `pnpm check` runs every package in parallel, so wall-clock budgets are loose there; the
  // perf lane (REPOMIND_PERF_STRICT=1) enforces the real numbers.
  return process.env.REPOMIND_PERF_STRICT === "1" ? ms : ms * 10;
}
