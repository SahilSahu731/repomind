import { describe, expect, it } from "vitest";
import { EdgeFlags, ENGINE_COMPAT, type RepoGraph } from "@repomind/core/graph";
import { aggregate, layoutGraph } from "@repomind/layout";
import { buildModel } from "./model";

/** RM-0615: budgets from 06 §10 on a synthetic 5,000-file repo. */
function bigGraph(n: number): RepoGraph {
  const files = Array.from({ length: n }, (_, i) => `packages/p${i % 12}/src/f${(i >> 4) % 40}/m${i}.ts`).sort();
  const edges: Array<[number, number, number]> = [];
  for (let i = 0; i < n; i++) for (const d of [7, 131, 977]) edges.push([i, (i + d) % n, EdgeFlags.STATIC]);
  edges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return {
    format: "repomind-graph",
    version: 1,
    engine: { name: "@repomind/core", version: "0", compat: ENGINE_COMPAT },
    source: { kind: "local", analyzedAt: "2026-01-01T00:00:00.000Z" },
    summary: { files: n, sourceFiles: n, edges: edges.length, packages: 0, cycles: 0, entryPoints: 0, loc: 0, languages: {}, frameworks: [], truncated: false },
    files: files.map((path) => ({ path, lang: "ts", kind: "source", loc: 1, bytes: 1, flags: 0 })),
    packages: [],
    edges,
    packageEdges: [],
    workspaces: [],
    entryPoints: [],
    cycles: [],
    diagnostics: { unresolved: [], skipped: [], totals: {} },
  };
}

describe("performance budgets", () => {
  const graph = bigGraph(5000);
  const model = buildModel(graph);

  it("re-aggregates a 5,000-file repo after a filter toggle in well under 500 ms", () => {
    aggregate(graph, { hide: { tests: true } }, { index: model.index });
    const t = performance.now();
    aggregate(graph, { hide: { tests: false, types: true, typeOnlyEdges: true } }, { index: model.index });
    expect(performance.now() - t).toBeLessThan(process.env.REPOMIND_PERF_STRICT === "1" ? 500 : 2500);
  });

  it("lays out ~300 visible nodes within budget", async () => {
    const expanded = ["packages", ...Array.from({ length: 7 }, (_, i) => `packages/p${i}/src`)];
    const visible = aggregate(graph, { expanded }, { index: model.index });
    expect(visible.nodes.length).toBeGreaterThan(250);
    expect(visible.nodes.length).toBeLessThan(350);
    // The viewer's layout worker lives for the whole session, so the budget is about a warm ELK.
    // The first big layout also pays for JIT compilation: log it, but budget the steady state.
    const t0 = performance.now();
    await layoutGraph(visible, { cache: false });
    const cold = performance.now() - t0;
    const runs: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = performance.now();
      await layoutGraph(visible, { cache: false });
      runs.push(performance.now() - t);
    }
    const ms = runs.sort((a, b) => a - b)[2]!;
    console.log(
      `layout of ${visible.nodes.length} nodes / ${visible.edges.length} edges: cold ${Math.round(cold)} ms, warm median ${Math.round(ms)} ms`,
    );
    // 06 §10: 500 ms in a Web Worker on a mid-range laptop. Strict only in the perf lane.
    expect(ms).toBeLessThan(process.env.REPOMIND_PERF_STRICT === "1" ? 500 : 5000);
  }, 60_000);
});
