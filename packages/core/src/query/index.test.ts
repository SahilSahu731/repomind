import { describe, expect, it } from "vitest";
import { budget } from "../../test/helpers";
import { EdgeFlags, ENGINE_COMPAT, FileFlags, type FileEdge, type RepoGraph } from "../graph/types";
import { createIndex, hotspots, impact, neighbors, shortestPath } from "./index";

function graph(n: number, edges: FileEdge[], entries: number[] = []): RepoGraph {
  const files = Array.from({ length: n }, (_, i) => ({
    path: `f${String(i).padStart(6, "0")}.ts`,
    lang: "ts" as const,
    kind: "source" as const,
    loc: 1,
    bytes: 1,
    flags: entries.includes(i) ? FileFlags.ENTRY : 0,
  }));
  return {
    format: "repomind-graph",
    version: 1,
    engine: { name: "@repomind/core", version: "0", compat: ENGINE_COMPAT },
    source: { kind: "local", analyzedAt: "x" },
    summary: {
      files: n,
      sourceFiles: n,
      edges: edges.length,
      packages: 0,
      cycles: 0,
      entryPoints: entries.length,
      loc: n,
      languages: { ts: n },
      frameworks: [],
      truncated: false,
    },
    files,
    packages: [],
    edges,
    packageEdges: [],
    workspaces: [],
    entryPoints: entries.map((file) => ({ file, reasons: ["config-entry"] })),
    cycles: [],
    diagnostics: { unresolved: [], skipped: [], totals: {} },
  };
}
const T = EdgeFlags.STATIC | EdgeFlags.TYPE_ONLY;

describe("graph queries (05 §3.9)", () => {
  // 0 → 1 → 2 → 3, 0 → 4 (type-only) → 3, 5 isolated, 2 ↔ 6 cycle
  const g = graph(
    7,
    [
      [0, 1, 1],
      [0, 4, T],
      [1, 2, 1],
      [2, 3, 1],
      [2, 6, 1],
      [4, 3, T],
      [6, 2, 1],
    ],
    [0],
  );
  const ix = createIndex(g);

  it("computes fan-in and fan-out", () => {
    expect([...ix.fanIn]).toEqual([0, 1, 2, 2, 1, 0, 1]);
    expect([...ix.fanOut]).toEqual([2, 1, 2, 0, 1, 0, 1]);
  });

  it("returns neighbors by layer, honoring includeTypeOnly", () => {
    expect(neighbors(ix, 0, { direction: "out", depth: 2 })).toEqual([
      [1, 4],
      [2, 3],
    ]);
    expect(neighbors(ix, 0, { direction: "out", depth: 2, includeTypeOnly: false })).toEqual([[1], [2]]);
    expect(neighbors(ix, 3, { direction: "in" })).toEqual([[2, 4]]);
    expect(neighbors(ix, 5, { direction: "out", depth: 3 })).toEqual([]);
  });

  it("finds shortest paths, through cycles and around type-only edges", () => {
    expect(shortestPath(ix, 0, 3)).toEqual([0, 4, 3]);
    expect(shortestPath(ix, 0, 3, { includeTypeOnly: false })).toEqual([0, 1, 2, 3]);
    expect(shortestPath(ix, 6, 3)).toEqual([6, 2, 3]);
    expect(shortestPath(ix, 3, 0)).toBeNull();
    expect(shortestPath(ix, 5, 0)).toBeNull();
    expect(shortestPath(ix, 2, 2)).toEqual([2]);
  });

  it("computes impact by depth with affected entry points (type-only skipped by default)", () => {
    expect(impact(ix, [3])).toEqual({
      dependents: [0, 1, 2, 6],
      byDepth: [[2], [1, 6], [0]],
      entryPoints: [0],
    });
    expect(impact(ix, [3], { includeTypeOnly: true }).byDepth[0]).toEqual([2, 4]);
    expect(impact(ix, [5]).dependents).toEqual([]);
  });

  it("ranks hotspots by fan-in", () => {
    expect(hotspots(ix, 2)).toEqual([
      { file: 2, fanIn: 2 },
      { file: 3, fanIn: 2 },
    ]);
  });

  it("rejects out-of-range files", () => {
    expect(() => neighbors(ix, 99, { direction: "out" })).toThrow(RangeError);
  });

  it("answers each query on a 20,000-node graph in under 50 ms", () => {
    const n = 20_000;
    const edges: FileEdge[] = [];
    for (let i = 0; i < n; i++) for (const d of [1, 7, 131]) if (i + d < n) edges.push([i, i + d, 1]);
    const big = createIndex(graph(n, edges, [0]));
    for (const run of [
      () => neighbors(big, 0, { direction: "out", depth: 5 }),
      () => shortestPath(big, 0, n - 1),
      () => impact(big, [n - 1]),
    ]) {
      const start = performance.now();
      run();
      expect(performance.now() - start).toBeLessThan(budget(50));
    }
  });
});
