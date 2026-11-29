import { EdgeFlags, FileFlags, type RepoGraph } from "../graph/types";

/** Compressed adjacency over a graph, built in O(V + E) (05 §3.9). */
export interface GraphIndex {
  readonly graph: RepoGraph;
  readonly size: number;
  /** Out-edges: targets of file i are outTargets[outOffsets[i] .. outOffsets[i+1]). */
  readonly outOffsets: Uint32Array;
  readonly outTargets: Uint32Array;
  readonly outFlags: Uint8Array;
  readonly inOffsets: Uint32Array;
  readonly inSources: Uint32Array;
  readonly inFlags: Uint8Array;
  readonly fanIn: Uint32Array;
  readonly fanOut: Uint32Array;
  readonly pathIndex: ReadonlyMap<string, number>;
}

export function createIndex(graph: RepoGraph): GraphIndex {
  const n = graph.files.length;
  const outOffsets = new Uint32Array(n + 1);
  const inOffsets = new Uint32Array(n + 1);
  for (const [from, to] of graph.edges) {
    outOffsets[from + 1]!++;
    inOffsets[to + 1]!++;
  }
  for (let i = 0; i < n; i++) {
    outOffsets[i + 1]! += outOffsets[i]!;
    inOffsets[i + 1]! += inOffsets[i]!;
  }
  const m = graph.edges.length;
  const outTargets = new Uint32Array(m);
  const outFlags = new Uint8Array(m);
  const inSources = new Uint32Array(m);
  const inFlags = new Uint8Array(m);
  const outFill = outOffsets.slice(0, n);
  const inFill = inOffsets.slice(0, n);
  const fanIn = new Uint32Array(n);
  const fanOut = new Uint32Array(n);
  for (const [from, to, flags] of graph.edges) {
    const o = outFill[from]!++;
    outTargets[o] = to;
    outFlags[o] = flags;
    const i = inFill[to]!++;
    inSources[i] = from;
    inFlags[i] = flags;
    if (from !== to) {
      fanOut[from]!++;
      fanIn[to]!++;
    }
  }
  const pathIndex = new Map(graph.files.map((f, i) => [f.path, i]));
  return {
    graph,
    size: n,
    outOffsets,
    outTargets,
    outFlags,
    inOffsets,
    inSources,
    inFlags,
    fanIn,
    fanOut,
    pathIndex,
  };
}

const skip = (flags: number, includeTypeOnly: boolean): boolean =>
  !includeTypeOnly && (flags & EdgeFlags.TYPE_ONLY) !== 0;

function check(ix: GraphIndex, file: number): void {
  if (!Number.isInteger(file) || file < 0 || file >= ix.size)
    throw new RangeError(`File index ${file} is out of range`);
}

/** Breadth-first layers of files around `file`, up to depth 5 (05 §3.9). Layer 0 is excluded. */
export function neighbors(
  ix: GraphIndex,
  file: number,
  o: { direction: "out" | "in"; depth?: number; includeTypeOnly?: boolean },
): number[][] {
  check(ix, file);
  const depth = Math.min(5, Math.max(1, o.depth ?? 1));
  const includeTypeOnly = o.includeTypeOnly ?? true;
  const [offsets, adj, flags] =
    o.direction === "out"
      ? [ix.outOffsets, ix.outTargets, ix.outFlags]
      : [ix.inOffsets, ix.inSources, ix.inFlags];
  const seen = new Uint8Array(ix.size);
  seen[file] = 1;
  const layers: number[][] = [];
  let frontier = [file];
  for (let d = 0; d < depth && frontier.length > 0; d++) {
    const next: number[] = [];
    for (const v of frontier) {
      for (let e = offsets[v]!; e < offsets[v + 1]!; e++) {
        const w = adj[e]!;
        if (seen[w] || skip(flags[e]!, includeTypeOnly)) continue;
        seen[w] = 1;
        next.push(w);
      }
    }
    if (next.length === 0) break;
    layers.push(next.sort((a, b) => a - b));
    frontier = next;
  }
  return layers;
}

/** The shortest dependency chain from `from` to `to` (from depends on … depends on to), or null. */
export function shortestPath(
  ix: GraphIndex,
  from: number,
  to: number,
  o: { includeTypeOnly?: boolean } = {},
): number[] | null {
  check(ix, from);
  check(ix, to);
  if (from === to) return [from];
  const includeTypeOnly = o.includeTypeOnly ?? true;
  const parent = new Int32Array(ix.size).fill(-1);
  parent[from] = from;
  let frontier = [from];
  while (frontier.length > 0) {
    const next: number[] = [];
    for (const v of frontier) {
      for (let e = ix.outOffsets[v]!; e < ix.outOffsets[v + 1]!; e++) {
        const w = ix.outTargets[e]!;
        if (parent[w] !== -1 || skip(ix.outFlags[e]!, includeTypeOnly)) continue;
        parent[w] = v;
        if (w === to) {
          const chain = [to];
          for (let c = to; c !== from; c = parent[c]!) chain.push(parent[c]!);
          return chain.reverse();
        }
        next.push(w);
      }
    }
    frontier = next;
  }
  return null;
}

/**
 * Everything that depends, directly or indirectly, on `files` (reverse BFS),
 * by depth, plus which dependents are entry points (05 §3.9). Type-only edges
 * are skipped by default because types don't break at runtime.
 */
export function impact(
  ix: GraphIndex,
  files: number[],
  o: { includeTypeOnly?: boolean } = {},
): { dependents: number[]; byDepth: number[][]; entryPoints: number[] } {
  const includeTypeOnly = o.includeTypeOnly ?? false;
  const seen = new Uint8Array(ix.size);
  for (const f of files) {
    check(ix, f);
    seen[f] = 1;
  }
  const byDepth: number[][] = [];
  let frontier = [...new Set(files)];
  while (frontier.length > 0) {
    const next: number[] = [];
    for (const v of frontier) {
      for (let e = ix.inOffsets[v]!; e < ix.inOffsets[v + 1]!; e++) {
        const w = ix.inSources[e]!;
        if (seen[w] || skip(ix.inFlags[e]!, includeTypeOnly)) continue;
        seen[w] = 1;
        next.push(w);
      }
    }
    if (next.length === 0) break;
    byDepth.push(next.sort((a, b) => a - b));
    frontier = next;
  }
  const dependents = byDepth.flat().sort((a, b) => a - b);
  const entryPoints = dependents.filter((i) => (ix.graph.files[i]!.flags & FileFlags.ENTRY) !== 0);
  return { dependents, byDepth, entryPoints };
}

/** Top files by fan-in among non-barrel source files (05 §3.8). */
export function hotspots(ix: GraphIndex, limit = 10): Array<{ file: number; fanIn: number }> {
  const out: Array<{ file: number; fanIn: number }> = [];
  ix.graph.files.forEach((f, i) => {
    if (f.kind === "source" && !(f.flags & FileFlags.BARREL) && ix.fanIn[i]! > 0)
      out.push({ file: i, fanIn: ix.fanIn[i]! });
  });
  return out.sort((a, b) => b.fanIn - a.fanIn || a.file - b.file).slice(0, limit);
}
