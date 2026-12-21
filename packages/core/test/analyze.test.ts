import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyze, AnalysisAbortedError } from "../src/analyze";
import { serializeGraph } from "../src/graph/serialize";
import { FileFlags } from "../src/graph/types";
import { validateGraph } from "../src/graph/validate";
import { analyzeTree, edgeList, entryList, FIXED_NOW, FIXTURES, packageEdgeList } from "./helpers";

const fixture = async (
  name: string,
  options: Parameters<typeof analyze>[0] extends infer O ? Partial<O> : never = {},
) => (await analyze({ root: path.join(FIXTURES, name), concurrency: 1, now: FIXED_NOW, ...options })).graph;

describe("golden graphs", () => {
  const names = readdirSync(FIXTURES)
    .filter((n) => !n.startsWith("."))
    .sort();
  it("has at least 10 fixtures", () => expect(names.length).toBeGreaterThanOrEqual(10));
  it.each(names)("%s matches its golden graph and validates", async (name) => {
    const graph = await fixture(name);
    validateGraph(graph);
    const readable = {
      summary: graph.summary,
      files: graph.files.map(
        (f) =>
          `${f.path} (${f.kind}, ${f.lang}, flags ${f.flags}${f.workspace !== undefined ? `, ws ${f.workspace}` : ""})`,
      ),
      edges: edgeList(graph),
      packageEdges: packageEdgeList(graph),
      workspaces: graph.workspaces,
      entryPoints: entryList(graph),
      cycles: graph.cycles.map((c) => c.map((i) => graph.files[i]!.path)),
      diagnostics: {
        ...graph.diagnostics,
        unresolved: graph.diagnostics.unresolved.map(
          (u) => `${graph.files[u.file]!.path}: ${u.specifier} (${u.code})`,
        ),
      },
    };
    await expect(JSON.stringify(readable, null, 2) + "\n").toMatchFileSnapshot(
      path.join(FIXTURES, "..", "golden", `${name}.json`),
    );
  });
});

describe("analyze()", () => {
  it("is deterministic across runs and concurrency levels", async () => {
    const root = path.join(FIXTURES, "next-app-router-route-groups");
    const a = await analyze({ root, concurrency: 1, now: FIXED_NOW });
    const b = await analyze({ root, concurrency: 8, now: FIXED_NOW });
    expect(serializeGraph(b.graph)).toBe(serializeGraph(a.graph));
  });

  it("uses the worker pool for larger trees and stays identical to single-threaded output", async () => {
    const files: Record<string, string> = {
      "package.json": JSON.stringify({ name: "big", main: "src/f0.ts" }),
    };
    for (let i = 0; i < 400; i++)
      files[`src/f${i}.ts`] =
        `import { x } from "./f${(i * 7 + 1) % 400}";\nimport type { T } from "./f${(i + 3) % 400}";\nexport const x = 1;\nexport type T = number;\n`;
    const one = await analyzeTree(files, { concurrency: 1 });
    const many = await analyzeTree(files, { concurrency: 4 });
    expect(serializeGraph(many)).toBe(serializeGraph(one));
    // Two (from, to) pairs coincide, so 800 imports merge into 798 edges.
    expect(one.summary.edges).toBe(798);
  }, 60_000);

  it("treats an invalid concurrency as the default instead of hanging", async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 200; i++) files[`f${i}.ts`] = "export {};\n";
    for (const concurrency of [Number.NaN, 0, -3, 2.7]) {
      expect((await analyzeTree(files, { concurrency })).summary.files).toBe(200);
    }
  });

  it("adds importSites only in local mode", async () => {
    const local = await fixture("ts-library-exports-map");
    const hosted = await fixture("ts-library-exports-map", { mode: "hosted" });
    expect(local.importSites?.length).toBeGreaterThan(0);
    expect(local.importSites?.[0]).toMatchObject({ specifier: "./types.js", line: 1, column: 28 });
    expect(hosted.importSites).toBeUndefined();
  });

  it("merges flags per pair and keeps TYPE_ONLY only when every import is type-only", async () => {
    const g = await analyzeTree({
      "a.ts":
        'import type { T } from "./b";\nimport { v } from "./b";\nimport type { U } from "./c";\nexport type { U } from "./c";\nconst l = () => import("./d");',
      "b.ts": "export const v = 1; export type T = 1;",
      "c.ts": "export type U = 1;",
      "d.ts": "export {};",
    });
    expect(edgeList(g)).toEqual([
      "a.ts -> b.ts [STATIC]",
      "a.ts -> c.ts [STATIC|TYPE_ONLY|REEXPORT]",
      "a.ts -> d.ts [DYNAMIC]",
    ]);
  });

  it("sets truncated and totals when limits are hit", async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 20; i++) files[`f${i}.ts`] = `import "./f${(i + 1) % 20}";\n`.repeat(3);
    const sourceLimited = await analyzeTree(files, { limits: { maxSourceFiles: 5 } });
    expect(sourceLimited.summary.truncated).toBe(true);
    expect(sourceLimited.diagnostics.totals.LIMIT_SOURCE_FILES).toBe(15);
    const fileLimited = await analyzeTree(files, { limits: { maxFiles: 3 } });
    expect(fileLimited.summary.truncated).toBe(true);
    expect(fileLimited.diagnostics.totals.LIMIT_FILES).toBe(1);
    const importLimited = await analyzeTree(files, { limits: { maxImportsPerFile: 1 } });
    expect(importLimited.diagnostics.totals.LIMIT_IMPORTS).toBe(20);
    const sizeLimited = await analyzeTree(
      { "big.ts": `export const s = "${"x".repeat(200)}";`, "small.ts": "export {};" },
      { limits: { maxParseBytes: 100 } },
    );
    // Nothing imports it, so the no-dependents fallback also makes it an entry point.
    expect(sizeLimited.files.find((f) => f.path === "big.ts")?.flags).toBe(
      FileFlags.TOO_LARGE | FileFlags.ENTRY,
    );
    expect(sizeLimited.diagnostics.totals.FILE_TOO_LARGE).toBe(1);
  });

  it("aborts within 1 second, stopping all workers", async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 3000; i++) files[`src/f${i}.ts`] = `import { a } from "./f${i + 1}";\n`.repeat(50);
    const { makeTree } = await import("./helpers");
    const { root, cleanup } = makeTree(files);
    try {
      const controller = new AbortController();
      let abortedAt = 0;
      const run = analyze({
        root,
        concurrency: 4,
        signal: controller.signal,
        onProgress: (p) => {
          if (p.step === "parsing" && p.done > 0 && !abortedAt) {
            abortedAt = performance.now();
            controller.abort();
          }
        },
      });
      await expect(run).rejects.toBeInstanceOf(AnalysisAbortedError);
      expect(abortedAt).toBeGreaterThan(0);
      expect(performance.now() - abortedAt).toBeLessThan(1000);
    } finally {
      cleanup();
    }
  }, 60_000);

  it("fails with AnalysisAbortedError when the timeout is exceeded", async () => {
    const files: Record<string, string> = {};
    for (let i = 0; i < 500; i++) files[`f${i}.ts`] = "export {};\n";
    await expect(analyzeTree(files, { limits: { timeoutMs: 1 } })).rejects.toBeInstanceOf(
      AnalysisAbortedError,
    );
  });

  it("marks binary code files and keeps imported binary assets as nodes", async () => {
    const g = await analyzeTree({
      "a.ts": 'import logo from "./logo.png";\nexport default logo;',
      "logo.png": Buffer.from([0x89, 0x50, 0, 1]),
      "unused.png": Buffer.from([0]),
      "weird.js": Buffer.from([0x61, 0, 0x62]),
    });
    expect(g.files.map((f) => `${f.path}:${f.kind}:${f.lang}`)).toEqual([
      "a.ts:source:ts",
      "logo.png:asset:asset",
    ]);
    expect(g.diagnostics.skipped).toEqual([
      { path: "unused.png", code: "BINARY" },
      { path: "weird.js", code: "BINARY" },
    ]);
  });

  it("reports invalid .repomind.yml without failing", async () => {
    const { makeTree } = await import("./helpers");
    const { root, cleanup } = makeTree({
      ".repomind.yml": "analysis:\n  exclude: 3\n",
      "a.ts": "export {};",
    });
    try {
      const result = await analyze({ root, concurrency: 1, now: FIXED_NOW });
      expect(result.configDiagnostics[0]).toMatchObject({ code: "CONFIG_INVALID", line: 2 });
      expect(result.graph.diagnostics.totals.CONFIG_INVALID).toBe(1);
    } finally {
      cleanup();
    }
  });
});
