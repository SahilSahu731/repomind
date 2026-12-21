/**
 * Graph diff (RM-1803): what changed between two graphs of the same repository, keyed by path
 * (file indexes differ between graphs). Answers "what did the AI change?" and is the patch format
 * for the live map. Pure and deterministic: every list is sorted.
 */
import type { DiagnosticCode, EntryReason, FileKind, LanguageId, PackageNode, RepoGraph } from "./types";

/** A file as the diff reports it: no indexes, so it means the same in either graph. */
export interface DiffFile {
  path: string;
  lang: LanguageId;
  kind: FileKind;
  loc: number;
  bytes: number;
  /** FileFlags bitmask. */
  flags: number;
}

export const FILE_FACTS = ["lang", "kind", "loc", "bytes", "flags"] as const;
export type FileFact = (typeof FILE_FACTS)[number];

export interface FileChange {
  path: string;
  before: DiffFile;
  after: DiffFile;
  /** Which facts differ, in FILE_FACTS order. */
  changed: FileFact[];
}

export interface DiffEdge {
  from: string;
  to: string;
  /** EdgeFlags bitmask. */
  flags: number;
}

export interface DiffEdgeChange {
  from: string;
  to: string;
  before: number;
  after: number;
}

export interface DiffPackageEdge {
  from: string;
  package: string;
  flags: number;
}

export interface DiffCycleChange {
  /** The cycle before (sorted paths). */
  before: string[];
  /** The cycle after (sorted paths). */
  after: string[];
}

export interface DiffEntryPoint {
  path: string;
  reasons: EntryReason[];
}

export interface DiffUnresolved {
  path: string;
  specifier: string;
  code: DiagnosticCode;
}

export interface GraphDiff {
  files: { added: DiffFile[]; removed: DiffFile[]; changed: FileChange[] };
  /** File → file imports. `changed`: the same pair, different flags (e.g. type-only became a value import). */
  edges: { added: DiffEdge[]; removed: DiffEdge[]; changed: DiffEdgeChange[] };
  packages: { added: PackageNode[]; removed: PackageNode[] };
  packageEdges: { added: DiffPackageEdge[]; removed: DiffPackageEdge[] };
  /**
   * Cycles as sorted path lists. A cycle that shares files with one from the other graph but isn't
   * identical (it grew, shrank, split or merged) is `changed`, paired with the cycle it overlaps most.
   */
  cycles: { introduced: string[][]; resolved: string[][]; changed: DiffCycleChange[] };
  entryPoints: { added: DiffEntryPoint[]; removed: DiffEntryPoint[] };
  /**
   * Unresolved imports that appeared or went away. Both graphs list at most DIAGNOSTICS_LIST_CAP,
   * so near that cap the lists may be incomplete.
   */
  unresolved: { added: DiffUnresolved[]; removed: DiffUnresolved[] };
}

const byPath = (a: { path: string }, b: { path: string }) => compare(a.path, b.path);
const byEdge = (a: { from: string; to: string }, b: { from: string; to: string }) =>
  compare(a.from, b.from) || compare(a.to, b.to);

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareLists(a: string[], b: string[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const c = compare(a[i]!, b[i]!);
    if (c !== 0) return c;
  }
  return a.length - b.length;
}

function fileOf(graph: RepoGraph, i: number): DiffFile {
  const f = graph.files[i]!;
  return { path: f.path, lang: f.lang, kind: f.kind, loc: f.loc, bytes: f.bytes, flags: f.flags };
}

/** A diff with nothing in it. */
export function emptyGraphDiff(): GraphDiff {
  return {
    files: { added: [], removed: [], changed: [] },
    edges: { added: [], removed: [], changed: [] },
    packages: { added: [], removed: [] },
    packageEdges: { added: [], removed: [] },
    cycles: { introduced: [], resolved: [], changed: [] },
    entryPoints: { added: [], removed: [] },
    unresolved: { added: [], removed: [] },
  };
}

/** True when the two graphs have the same structure (nothing to report). */
export function isEmptyGraphDiff(diff: GraphDiff): boolean {
  return Object.values(diff).every((group) =>
    Object.values(group as Record<string, unknown[]>).every((list) => list.length === 0),
  );
}

/** What changed from `before` to `after`. A rename shows as a removed file plus an added one. */
export function diffGraphs(before: RepoGraph, after: RepoGraph): GraphDiff {
  const diff = emptyGraphDiff();
  if (before === after) return diff;

  // Files. Map each before index to its after index (-1: removed).
  const afterIndex = new Map(after.files.map((f, i) => [f.path, i]));
  const toAfter = new Int32Array(before.files.length).fill(-1);
  const kept = new Uint8Array(after.files.length);
  before.files.forEach((f, i) => {
    const j = afterIndex.get(f.path);
    if (j === undefined) {
      diff.files.removed.push(fileOf(before, i));
      return;
    }
    toAfter[i] = j;
    kept[j] = 1;
    const b = fileOf(before, i);
    const a = fileOf(after, j);
    const changed = FILE_FACTS.filter((k) => a[k] !== b[k]);
    if (changed.length > 0) diff.files.changed.push({ path: f.path, before: b, after: a, changed });
  });
  after.files.forEach((_, j) => {
    if (!kept[j]) diff.files.added.push(fileOf(after, j));
  });

  // File edges, compared in after-index space.
  const n = after.files.length;
  const beforeEdges = new Map<number, number>();
  for (const [from, to, flags] of before.edges) {
    const f = toAfter[from]!;
    const t = toAfter[to]!;
    if (f < 0 || t < 0) {
      diff.edges.removed.push({ from: before.files[from]!.path, to: before.files[to]!.path, flags });
    } else beforeEdges.set(f * n + t, flags);
  }
  for (const [from, to, flags] of after.edges) {
    const key = from * n + to;
    const old = beforeEdges.get(key);
    const ref = { from: after.files[from]!.path, to: after.files[to]!.path };
    if (old === undefined) diff.edges.added.push({ ...ref, flags });
    else {
      beforeEdges.delete(key);
      if (old !== flags) diff.edges.changed.push({ ...ref, before: old, after: flags });
    }
  }
  for (const [key, flags] of beforeEdges) {
    diff.edges.removed.push({
      from: after.files[Math.floor(key / n)]!.path,
      to: after.files[key % n]!.path,
      flags,
    });
  }

  // Packages and package edges, keyed by name.
  const pkgKey = (p: PackageNode) => `${p.kind}\0${p.name}`;
  const beforePkgs = new Set(before.packages.map(pkgKey));
  const afterPkgs = new Set(after.packages.map(pkgKey));
  diff.packages.added = after.packages.filter((p) => !beforePkgs.has(pkgKey(p)));
  diff.packages.removed = before.packages.filter((p) => !afterPkgs.has(pkgKey(p)));
  const pkgEdges = (g: RepoGraph) =>
    new Map(
      g.packageEdges.map(([from, pkg, flags]) => {
        const e = { from: g.files[from]!.path, package: g.packages[pkg]!.name, flags };
        return [`${e.from}\0${e.package}`, e] as const;
      }),
    );
  const beforePkgEdges = pkgEdges(before);
  const afterPkgEdges = pkgEdges(after);
  for (const [k, e] of afterPkgEdges) if (!beforePkgEdges.has(k)) diff.packageEdges.added.push(e);
  for (const [k, e] of beforePkgEdges) if (!afterPkgEdges.has(k)) diff.packageEdges.removed.push(e);

  diffCycles(before, after, diff);

  // Entry points.
  const entries = (g: RepoGraph) =>
    new Map(g.entryPoints.map((e) => [g.files[e.file]!.path, e.reasons] as const));
  const beforeEntries = entries(before);
  const afterEntries = entries(after);
  for (const [path, reasons] of afterEntries)
    if (!beforeEntries.has(path)) diff.entryPoints.added.push({ path, reasons: [...reasons] });
  for (const [path, reasons] of beforeEntries)
    if (!afterEntries.has(path)) diff.entryPoints.removed.push({ path, reasons: [...reasons] });

  // Unresolved imports.
  const unresolved = (g: RepoGraph) =>
    new Map(
      g.diagnostics.unresolved.map((u) => {
        const ref = { path: g.files[u.file]!.path, specifier: u.specifier, code: u.code };
        return [`${ref.path}\0${ref.specifier}\0${ref.code}`, ref] as const;
      }),
    );
  const beforeUnresolved = unresolved(before);
  const afterUnresolved = unresolved(after);
  for (const [k, u] of afterUnresolved) if (!beforeUnresolved.has(k)) diff.unresolved.added.push(u);
  for (const [k, u] of beforeUnresolved) if (!afterUnresolved.has(k)) diff.unresolved.removed.push(u);

  // Deterministic order everywhere.
  diff.files.added.sort(byPath);
  diff.files.removed.sort(byPath);
  diff.files.changed.sort(byPath);
  diff.edges.added.sort(byEdge);
  diff.edges.removed.sort(byEdge);
  diff.edges.changed.sort(byEdge);
  const byPkgEdge = (a: DiffPackageEdge, b: DiffPackageEdge) =>
    compare(a.from, b.from) || compare(a.package, b.package);
  diff.packageEdges.added.sort(byPkgEdge);
  diff.packageEdges.removed.sort(byPkgEdge);
  diff.entryPoints.added.sort(byPath);
  diff.entryPoints.removed.sort(byPath);
  const byUnresolved = (a: DiffUnresolved, b: DiffUnresolved) =>
    compare(a.path, b.path) || compare(a.specifier, b.specifier) || compare(a.code, b.code);
  diff.unresolved.added.sort(byUnresolved);
  diff.unresolved.removed.sort(byUnresolved);
  return diff;
}

function diffCycles(before: RepoGraph, after: RepoGraph, diff: GraphDiff): void {
  const asPaths = (g: RepoGraph) =>
    g.cycles.map((c) => c.map((i) => g.files[i]!.path).sort(compare)).sort(compareLists);
  const beforeCycles = asPaths(before);
  const afterCycles = asPaths(after);
  const key = (c: string[]) => c.join("\0");
  const beforeKeys = new Set(beforeCycles.map(key));
  const afterKeys = new Set(afterCycles.map(key));
  // Which before cycle each file was in (a file is in at most one strongly connected component).
  const beforeOf = new Map<string, number>();
  beforeCycles.forEach((c, i) => c.forEach((p) => beforeOf.set(p, i)));
  const paired = new Set<number>();
  for (const cycle of afterCycles) {
    if (beforeKeys.has(key(cycle))) continue;
    const overlap = new Map<number, number>();
    for (const p of cycle) {
      const i = beforeOf.get(p);
      if (i !== undefined) overlap.set(i, (overlap.get(i) ?? 0) + 1);
    }
    let best = -1;
    for (const [i, count] of overlap) {
      if (best < 0 || count > overlap.get(best)! || (count === overlap.get(best)! && i < best)) best = i;
    }
    if (best < 0) diff.cycles.introduced.push(cycle);
    else {
      paired.add(best);
      diff.cycles.changed.push({ before: beforeCycles[best]!, after: cycle });
    }
  }
  const afterOf = new Map<string, number>();
  afterCycles.forEach((c, i) => c.forEach((p) => afterOf.set(p, i)));
  beforeCycles.forEach((c, i) => {
    if (afterKeys.has(key(c)) || paired.has(i)) return;
    // Merged into a cycle that was paired with another one: still changed, not resolved.
    const into = c.map((p) => afterOf.get(p)).find((j) => j !== undefined);
    if (into === undefined) diff.cycles.resolved.push(c);
    else diff.cycles.changed.push({ before: c, after: afterCycles[into]! });
  });
  diff.cycles.changed.sort((a, b) => compareLists(a.after, b.after) || compareLists(a.before, b.before));
}
