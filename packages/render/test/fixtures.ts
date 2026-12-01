import { EdgeFlags, ENGINE_COMPAT, type FileKind, type RepoGraph } from "@repomind/core";
import type { LayoutDiff, ViewState } from "@repomind/layout";

interface Spec {
  files: Array<string | [string, FileKind]>;
  edges?: Array<[string, string, number?]>;
  packages?: Array<[string, string]>;
  cycles?: string[][];
  entries?: string[];
}

export function makeGraph(spec: Spec): RepoGraph {
  const files = spec.files
    .map((f) => (typeof f === "string" ? ([f, "source"] as [string, FileKind]) : f))
    .sort(([a], [b]) => (a < b ? -1 : 1));
  const index = new Map(files.map(([p], i) => [p, i]));
  const at = (p: string): number => index.get(p)!;
  const pkgNames = [...new Set((spec.packages ?? []).map(([, n]) => n))].sort();
  const entries = new Set(spec.entries ?? []);
  return {
    format: "repomind-graph",
    version: 1,
    engine: { name: "@repomind/core", version: "0.0.0", compat: ENGINE_COMPAT },
    source: { kind: "local", analyzedAt: "2026-01-01T00:00:00.000Z" },
    summary: {
      files: files.length,
      sourceFiles: files.length,
      edges: spec.edges?.length ?? 0,
      packages: pkgNames.length,
      cycles: spec.cycles?.length ?? 0,
      entryPoints: entries.size,
      loc: 0,
      languages: {},
      frameworks: [],
      truncated: false,
    },
    files: files.map(([path, kind]) => ({ path, lang: "ts", kind, loc: 1, bytes: 1, flags: entries.has(path) ? 1 : 0 })),
    packages: pkgNames.map((name) => ({ name, kind: "npm" as const })),
    edges: (spec.edges ?? [])
      .map(([a, b, f]) => [at(a), at(b), f ?? EdgeFlags.STATIC] as [number, number, number])
      .sort((x, y) => x[0] - y[0] || x[1] - y[1]),
    packageEdges: (spec.packages ?? [])
      .map(([from, n]) => [at(from), pkgNames.indexOf(n), EdgeFlags.STATIC] as [number, number, number])
      .sort((x, y) => x[0] - y[0] || x[1] - y[1]),
    workspaces: [],
    entryPoints: [...entries].map((p) => ({ file: at(p), reasons: ["config-entry" as const] })).sort((a, b) => a.file - b.file),
    cycles: (spec.cycles ?? []).map((c) => c.map(at).sort((a, b) => a - b)),
    diagnostics: { unresolved: [], skipped: [], totals: {} },
  };
}

export const HOSTILE_NAMES = [
  "src/<script>alert(1)<\\script>.ts",
  'src/a"b\'c&d.ts',
  "src/`rm -rf`.ts",
  "src/@everyone ping.ts",
  "src/" + "very-long-name-".repeat(12) + "end.ts",
  "src/ctrl\u0007bell‮evil.ts",
  "src/]] --> x[\"pwn\"].ts",
  "src/<img src=x onerror=alert(1)>/inner.ts",
];

export interface Fixture {
  name: string;
  graph: RepoGraph;
  view: ViewState;
}

const diff: LayoutDiff = {
  files: { added: ["src/new/feature.ts"], removed: ["src/old.ts"] },
  edges: { added: [["src/app.ts", "src/new/feature.ts", 1]], removed: [["src/app.ts", "src/old.ts", 1]] },
  changedFiles: ["src/app.ts"],
};

export const FIXTURES: Fixture[] = [
  {
    name: "next-app",
    graph: makeGraph({
      files: ["app/page.tsx", "app/layout.tsx", "app/api/route.ts", "components/Button.tsx", "components/Card.tsx", "lib/db.ts", "lib/auth.ts"],
      edges: [
        ["app/page.tsx", "components/Card.tsx"],
        ["app/page.tsx", "lib/db.ts"],
        ["app/layout.tsx", "lib/auth.ts"],
        ["app/api/route.ts", "lib/db.ts", EdgeFlags.DYNAMIC],
        ["components/Card.tsx", "components/Button.tsx"],
        ["lib/auth.ts", "lib/db.ts", EdgeFlags.STATIC | EdgeFlags.TYPE_ONLY],
      ],
      packages: [["lib/db.ts", "pg"], ["app/page.tsx", "react"]],
      entries: ["app/page.tsx", "app/layout.tsx"],
    }),
    view: { expanded: ["app", "lib"] },
  },
  {
    name: "monorepo",
    graph: makeGraph({
      files: [
        "apps/web/src/main.ts", "apps/web/src/routes.ts",
        "packages/ui/src/index.ts", "packages/ui/src/button.ts",
        "packages/core/src/index.ts", "packages/core/src/graph.ts", "packages/core/src/parse.ts",
      ],
      edges: [
        ["apps/web/src/main.ts", "apps/web/src/routes.ts"],
        ["apps/web/src/routes.ts", "packages/ui/src/index.ts"],
        ["apps/web/src/main.ts", "packages/core/src/index.ts"],
        ["packages/ui/src/index.ts", "packages/ui/src/button.ts"],
        ["packages/core/src/index.ts", "packages/core/src/graph.ts"],
        ["packages/core/src/graph.ts", "packages/core/src/parse.ts"],
      ],
    }),
    view: { expanded: [] },
  },
  {
    name: "cycle",
    graph: makeGraph({
      files: ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts"],
      edges: [
        ["src/a.ts", "src/b.ts"],
        ["src/b.ts", "src/c.ts"],
        ["src/c.ts", "src/a.ts"],
        ["src/c.ts", "src/d.ts"],
      ],
      cycles: [["src/a.ts", "src/b.ts", "src/c.ts"]],
    }),
    view: { expanded: ["src"] },
  },
  {
    name: "diff",
    graph: makeGraph({
      files: ["src/app.ts", "src/new/feature.ts", "src/util.ts"],
      edges: [
        ["src/app.ts", "src/new/feature.ts"],
        ["src/app.ts", "src/util.ts"],
      ],
    }),
    view: { mode: "diff", diff, expanded: ["src", "src/new"] },
  },
  {
    name: "hostile",
    graph: makeGraph({
      files: HOSTILE_NAMES,
      edges: [
        [HOSTILE_NAMES[0]!, HOSTILE_NAMES[1]!],
        [HOSTILE_NAMES[2]!, HOSTILE_NAMES[3]!],
        [HOSTILE_NAMES[6]!, HOSTILE_NAMES[7]!],
      ],
      packages: [[HOSTILE_NAMES[0]!, "<svg onload=alert(1)>"]],
    }),
    view: { expanded: ["src", "src/<img src=x onerror=alert(1)>"], packagesExpanded: true },
  },
];
