import { createIndex, EdgeFlags, hotspots, shortestPath, type GraphIndex, type RepoGraph } from "@repomind/core/graph";
import type { VisibleGraph } from "@repomind/layout";

/** Facts about a graph the viewer derives once per graph (paths, folders, lookups). */
export interface GraphModel {
  graph: RepoGraph;
  index: GraphIndex;
  paths: string[];
  fileIndex: Map<string, number>;
  dirs: Set<string>;
  /** Cycle id per file (index into graph.cycles), or -1. */
  cycleOf: Int32Array;
  hot: Array<{ file: number; fanIn: number }>;
}

export const dirname = (p: string): string => {
  const i = p.lastIndexOf("/");
  return i < 0 ? "" : p.slice(0, i);
};

/** "a/b/c.ts" → ["a", "a/b"] */
export function ancestors(path: string): string[] {
  const out: string[] = [];
  for (let i = path.indexOf("/"); i >= 0; i = path.indexOf("/", i + 1)) out.push(path.slice(0, i));
  return out;
}

export function buildModel(graph: RepoGraph): GraphModel {
  const index = createIndex(graph);
  const paths = graph.files.map((f) => f.path);
  const fileIndex = new Map(paths.map((p, i) => [p, i]));
  const dirs = new Set<string>();
  for (const p of paths) for (const d of ancestors(p)) dirs.add(d);
  const cycleOf = new Int32Array(paths.length).fill(-1);
  graph.cycles.forEach((c, ci) => c.forEach((f) => (cycleOf[f] = ci)));
  return { graph, index, paths, fileIndex, dirs, cycleOf, hot: hotspots(index, 20) };
}

/** Id of the visible node that shows `path` (a file, or the collapsed folder holding it). */
export function visibleIdFor(visible: VisibleGraph, ids: Set<string>, path: string): string | null {
  if (ids.has(`f:${path}`)) return `f:${path}`;
  if (ids.has(`d:${path}`)) return `d:${path}`;
  const up = ancestors(path).reverse();
  for (const d of up) if (ids.has(`d:${d}`)) return `d:${d}`;
  return visible.nodes.find((n) => n.kind === "group" && !n.expanded && path.startsWith(`${n.path}/`))?.id ?? null;
}

export interface FileFacts {
  imports: number[];
  importedBy: number[];
  packages: string[];
  typeOnly: Set<number>;
}

export function fileFacts(m: GraphModel, file: number): FileFacts {
  const imports: number[] = [];
  const importedBy: number[] = [];
  const typeOnly = new Set<number>();
  for (const [from, to, flags] of m.graph.edges) {
    if (from === file) {
      imports.push(to);
      if (flags & EdgeFlags.TYPE_ONLY) typeOnly.add(to);
    } else if (to === file) importedBy.push(from);
  }
  const packages = m.graph.packageEdges.filter(([from]) => from === file).map(([, pkg]) => m.graph.packages[pkg]!.name);
  return { imports, importedBy, packages, typeOnly };
}

/** The shortest import path between two files, as file indices (empty when there is none). */
export function findPath(m: GraphModel, from: string, to: string): number[] {
  const a = m.fileIndex.get(from);
  const b = m.fileIndex.get(to);
  if (a === undefined || b === undefined) return [];
  return shortestPath(m.index, a, b) ?? [];
}

export const entryReasons = (m: GraphModel, file: number): string[] =>
  m.graph.entryPoints.find((e) => e.file === file)?.reasons ?? [];
