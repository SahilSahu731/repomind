import { describe, expect, it } from "vitest";
import { F } from "../extract/extractJs";
import { serializeGraph } from "./serialize";
import { EdgeFlags, ENGINE_COMPAT, FileFlags, type RepoGraph } from "./types";
import { GraphValidationError, validateGraph } from "./validate";

function base(): RepoGraph {
  return {
    format: "repomind-graph",
    version: 1,
    engine: { name: "@repomind/core", version: "1.0.0", compat: ENGINE_COMPAT },
    source: { kind: "local", analyzedAt: "2026-01-01T00:00:00.000Z" },
    summary: {
      files: 3,
      sourceFiles: 3,
      edges: 2,
      packages: 1,
      cycles: 0,
      entryPoints: 1,
      loc: 120,
      languages: { ts: 1, tsx: 2 },
      frameworks: ["next", "react"],
      truncated: false,
    },
    files: [
      { path: "src/app/page.tsx", lang: "tsx", kind: "source", loc: 40, bytes: 1200, flags: FileFlags.ENTRY },
      { path: "src/components/Cart.tsx", lang: "tsx", kind: "source", loc: 60, bytes: 1900, flags: 0 },
      { path: "src/lib/cart.ts", lang: "ts", kind: "source", loc: 20, bytes: 610, flags: 0 },
    ],
    packages: [{ name: "react", kind: "npm" }],
    edges: [
      [0, 1, 1],
      [1, 2, 1],
    ],
    packageEdges: [[1, 0, 1]],
    workspaces: [],
    entryPoints: [{ file: 0, reasons: ["next-app"] }],
    cycles: [],
    diagnostics: { unresolved: [], skipped: [], totals: {} },
  };
}

const broken = (mutate: (g: RepoGraph) => void): RepoGraph => {
  const g = structuredClone(base());
  mutate(g);
  return g;
};

describe("validateGraph", () => {
  it("accepts the 05 §2 example", () => {
    expect(validateGraph(base()).summary.files).toBe(3);
  });

  it.each<[string, (g: RepoGraph) => void, RegExp]>([
    ["schema: wrong format", (g) => ((g as { format: string }).format = "other"), /format/],
    [
      "schema: unknown key",
      (g) => ((g as unknown as Record<string, unknown>).extra = 1),
      /extra|Unrecognized/i,
    ],
    ["1. unsorted paths", (g) => ([g.files[0], g.files[1]] = [g.files[1]!, g.files[0]!]), /strictly after/],
    ["1. duplicate path", (g) => (g.files[1]!.path = g.files[0]!.path), /strictly after/],
    ["1. edge index out of range", (g) => (g.edges[1] = [1, 9, 1]), /out of range/],
    ["1. entry index out of range", (g) => (g.entryPoints[0]!.file = 7), /out of range/],
    ["1. cycle index out of range", (g) => ((g.cycles = [[1, 8]]), (g.summary.cycles = 1)), /out of range/],
    [
      "1. diagnostics index out of range",
      (g) => (g.diagnostics.unresolved = [{ file: 5, specifier: "x", code: "UNRESOLVED_RELATIVE" }]),
      /out of range/,
    ],
    [
      "2. duplicate edge pair",
      (g) => (
        (g.edges = [
          [0, 1, 1],
          [0, 1, 2],
          [1, 2, 1],
        ]),
        (g.summary.edges = 3)
      ),
      /duplicate/,
    ],
    [
      "2. unsorted edges",
      (g) =>
        (g.edges = [
          [1, 2, 1],
          [0, 1, 1],
        ]),
      /not sorted/,
    ],
    [
      "2. self-import missing from cycles",
      (g) => (
        (g.edges = [
          [0, 1, 1],
          [1, 1, 1],
          [1, 2, 1],
        ]),
        (g.summary.edges = 3)
      ),
      /self-import/,
    ],
    [
      "3. TYPE_ONLY with REQUIRE",
      (g) => (g.edges[0] = [0, 1, EdgeFlags.REQUIRE | EdgeFlags.TYPE_ONLY]),
      /TYPE_ONLY/,
    ],
    ["3. TYPE_ONLY alone", (g) => (g.edges[0] = [0, 1, EdgeFlags.TYPE_ONLY]), /TYPE_ONLY without/],
    ["4. ENTRY flag without entry point", (g) => (g.files[1]!.flags = FileFlags.ENTRY), /ENTRY flag/],
    ["4. entry point without ENTRY flag", (g) => (g.files[0]!.flags = 0), /ENTRY flag/],
    ["5. summary count mismatch", (g) => (g.summary.edges = 5), /summary.edges/],
    ["5. languages mismatch", (g) => (g.summary.languages = { ts: 3 }), /languages/],
    ["5. loc mismatch", (g) => (g.summary.loc = 1), /summary.loc/],
  ])("rejects %s", (_name, mutate, message) => {
    expect(() => validateGraph(broken(mutate))).toThrow(GraphValidationError);
    expect(() => validateGraph(broken(mutate))).toThrow(message);
  });

  it("accepts a self-import listed as a one-member cycle", () => {
    const g = broken((x) => {
      x.edges = [
        [0, 1, 1],
        [1, 1, 1],
        [1, 2, 1],
      ];
      x.summary.edges = 3;
      x.cycles = [[1]];
      x.summary.cycles = 1;
    });
    expect(() => validateGraph(g)).not.toThrow();
  });
});

describe("serializeGraph", () => {
  it("gives identical bytes for the same graph, whatever the key order", () => {
    const g = base();
    const reordered = JSON.parse(
      JSON.stringify({
        ...g,
        files: g.files.map((f) => ({
          flags: f.flags,
          bytes: f.bytes,
          path: f.path,
          kind: f.kind,
          lang: f.lang,
          loc: f.loc,
        })),
      }),
    ) as RepoGraph;
    reordered.summary = { ...g.summary, languages: { tsx: 2, ts: 1 } };
    expect(serializeGraph(reordered)).toBe(serializeGraph(g));
    expect(serializeGraph(g)).toBe(serializeGraph(structuredClone(g)));
  });

  it("drops undefined values and round-trips through JSON", () => {
    const g = base();
    (g.source as { owner?: string | undefined }).owner = undefined;
    const text = serializeGraph(g);
    expect(text).not.toContain("owner");
    expect(validateGraph(JSON.parse(text))).toEqual(JSON.parse(JSON.stringify(g)));
  });
});

describe("EdgeFlags mirror", () => {
  it("keeps the worker-side copy in sync", () => {
    expect(F).toEqual(EdgeFlags);
  });
});
