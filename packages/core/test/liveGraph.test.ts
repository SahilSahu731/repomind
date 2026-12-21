import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { analyze } from "../src/analyze";
import { diffGraphs, isEmptyGraphDiff, type GraphDiff } from "../src/graph/diff";
import { serializeGraph } from "../src/graph/serialize";
import type { RepoGraph } from "../src/graph/types";
import { createLiveGraph, type LiveGraph } from "../src/live/liveGraph";
import { FIXED_NOW, makeTree } from "./helpers";

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

const BASE = {
  "package.json": { name: "live", main: "src/index.ts", dependencies: { zod: "3" } },
  "tsconfig.json": { compilerOptions: { baseUrl: ".", paths: { "@/*": ["src/*"] } } },
  ".gitignore": "*.log\ntmp/\n",
  "src/index.ts": 'import "@/a";\nimport "@/lib/util";\n',
  "src/a.ts": 'import "@/lib/util";\nimport "zod";\n',
  "src/lib/util.ts": 'import "node:fs";\nexport const util = 1;\n',
  "src/lib/data.json": '{ "x": 1 }\n',
};

function setup(files: Record<string, string | object> = BASE): string {
  const { root, cleanup } = makeTree(files);
  cleanups.push(cleanup);
  return root;
}

const live = (root: string) => createLiveGraph({ root, concurrency: 1, now: FIXED_NOW });

/** The live graph must serialize exactly like a fresh analysis. */
async function expectFresh(graph: LiveGraph, root: string) {
  const fresh = await analyze({ root, concurrency: 1, now: FIXED_NOW });
  expect(serializeGraph(graph.graph)).toBe(serializeGraph(fresh.graph));
}

/** The diff must account for every count change, and be empty when nothing changed. */
function expectConsistentDiff(before: RepoGraph, after: RepoGraph, diff: GraphDiff) {
  expect(diff.files.added.length - diff.files.removed.length).toBe(after.files.length - before.files.length);
  expect(diff.edges.added.length - diff.edges.removed.length).toBe(after.edges.length - before.edges.length);
  expect(diff.packages.added.length - diff.packages.removed.length).toBe(
    after.packages.length - before.packages.length,
  );
  expect(diff.packageEdges.added.length - diff.packageEdges.removed.length).toBe(
    after.packageEdges.length - before.packageEdges.length,
  );
  expect(diff.entryPoints.added.length - diff.entryPoints.removed.length).toBe(
    after.entryPoints.length - before.entryPoints.length,
  );
  expect(diffGraphs(before, after)).toEqual(diff);
  if (serializeGraph(before) === serializeGraph(after)) expect(isEmptyGraphDiff(diff)).toBe(true);
}

function write(root: string, rel: string, text: string) {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
}

describe("createLiveGraph (RM-1802)", () => {
  it("starts with the same graph as analyze()", async () => {
    const root = setup();
    const g = await live(root);
    expect(g.last.scope).toBe("full");
    await expectFresh(g, root);
  });

  it("reports what each update changed (RM-1803)", async () => {
    const root = setup();
    const g = await live(root);
    expect(g.last.diff).toBeNull();
    write(root, "src/b.ts", 'import "@/a";\n');
    const u = await g.update(["src/b.ts"]);
    expect(u.diff!.files.added.map((f) => f.path)).toEqual(["src/b.ts"]);
    expect(u.diff!.edges.added).toEqual([{ from: "src/b.ts", to: "src/a.ts", flags: 33 }]);
    const none = await g.update(["../outside.ts"]);
    expect(isEmptyGraphDiff(none.diff!)).toBe(true);
    expect(none.graph).toBe(u.graph);
  });

  it("knows when it is already current for some paths (isCurrent)", async () => {
    const root = setup();
    const g = await live(root);
    expect(g.isCurrent(["src/a.ts", "src/index.ts", "src/new-file.ts", "../outside.ts"])).toBe(true);
    write(root, "src/a.ts", 'import "@/lib/util";\n');
    expect(g.isCurrent(["src/a.ts"])).toBe(false);
    expect(g.isCurrent(["src/index.ts"])).toBe(true);
    await g.update(["src/a.ts"]);
    expect(g.isCurrent(["src/a.ts"])).toBe(true);
    write(root, "src/b.ts", "export const b = 1;\n");
    expect(g.isCurrent(["src/b.ts"])).toBe(false);
    rmSync(path.join(root, "src/lib"), { recursive: true });
    expect(g.isCurrent(["src/lib"])).toBe(false);
    expect(g.isCurrent(["src/lib/util.ts"])).toBe(false);
    expect(g.isCurrent([""])).toBe(false);
  });

  it("handles an edit with discovery and resolution reused", async () => {
    const root = setup();
    const g = await live(root);
    write(root, "src/a.ts", 'import "@/index";\nimport "./lib/data.json";\n');
    const u = await g.update(["src/a.ts"]);
    expect(u.scope).toBe("edits");
    expect(u.parse).toEqual({ parsed: 1, reused: 2 });
    await expectFresh(g, root);
  });

  it("rebuilds the project context when files are added or removed", async () => {
    const root = setup();
    const g = await live(root);
    write(root, "src/feature/new.ts", 'import "@/a";\n');
    const added = await g.update([path.join(root, "src/feature/new.ts")]);
    expect(added.scope).toBe("files");
    await expectFresh(g, root);

    rmSync(path.join(root, "src/lib"), { recursive: true });
    const removed = await g.update(["src/lib"]);
    expect(removed.scope).toBe("files");
    await expectFresh(g, root);
  });

  it("walks again when a config or ignore file changes", async () => {
    const root = setup();
    const g = await live(root);
    write(
      root,
      "tsconfig.json",
      JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": ["src/lib/*"] } } }),
    );
    expect((await g.update(["tsconfig.json"])).scope).toBe("full");
    await expectFresh(g, root);

    write(root, ".gitignore", "*.log\n");
    write(root, "tmp/kept.ts", 'import "@/a";\n');
    expect((await g.update([".gitignore", "tmp/kept.ts"])).scope).toBe("full");
    await expectFresh(g, root);
  });

  it("ignores paths outside the root and files inside ignored folders", async () => {
    const root = setup();
    const g = await live(root);
    write(root, "node_modules/zod/index.js", "module.exports = {};\n");
    write(root, "debug.log", "noise\n");
    const u = await g.update(["node_modules/zod/index.js", "debug.log", "/elsewhere/file.ts", "../up.ts"]);
    expect(u.scope).toBe("edits");
    expect(u.parse.parsed).toBe(0);
    await expectFresh(g, root);
  });

  it("runs updates in order when they overlap", async () => {
    const root = setup();
    const g = await live(root);
    write(root, "src/b.ts", 'import "@/a";\n');
    const first = g.update(["src/b.ts"]);
    write(root, "src/c.ts", 'import "@/b";\n');
    const second = g.update(["src/c.ts"]);
    await Promise.all([first, second]);
    await expectFresh(g, root);
  });

  // Seeded random edit sequences: after every step the live graph must equal a fresh analysis.
  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    "stays identical to analyze() through random edits (seed %i)",
    async (seed) => {
      const root = setup();
      const g = await live(root);
      let s = seed * 2654435761;
      const rand = () => {
        // mulberry32
        s |= 0;
        s = (s + 0x6d2b79f5) | 0;
        let t = Math.imul(s ^ (s >>> 15), 1 | s);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;

      const sources = (): string[] => {
        const out: string[] = [];
        const visit = (dir: string) => {
          const abs = path.join(root, dir);
          if (!existsSync(abs)) return;
          for (const name of readdirSync(abs)) {
            const rel = dir ? `${dir}/${name}` : name;
            if (statSync(path.join(root, rel)).isDirectory()) visit(rel);
            else if (rel.endsWith(".ts")) out.push(rel);
          }
        };
        visit("src");
        return out.sort();
      };
      const aliasOf = (rel: string) => `@/${rel.slice("src/".length).replace(/\.ts$/, "")}`;
      const body = () => {
        const lines: string[] = [];
        const targets = sources();
        const n = Math.floor(rand() * 4);
        for (let i = 0; i < n; i++) {
          const r = rand();
          if (r < 0.6 && targets.length) lines.push(`import "${aliasOf(pick(targets))}";`);
          else if (r < 0.7) lines.push('import "zod";');
          else if (r < 0.8) lines.push('import "./missing-module";');
          else if (r < 0.9) lines.push('import data from "@/lib/data.json";');
          else lines.push(`import type { T } from "${targets.length ? aliasOf(pick(targets)) : "@/a"}";`);
        }
        lines.push(`export const v${Math.floor(rand() * 1e6)} = 1;`);
        return `${lines.join("\n")}\n`;
      };
      const dirs = ["src", "src/lib", "src/feature", "src/feature/deep", "src/ui"];

      const scopes = { edits: 0, files: 0, full: 0 };
      for (let step = 0; step < 30; step++) {
        const files = sources();
        const op = rand();
        let changed: string[];
        if (op < 0.35 && files.length) {
          const f = pick(files);
          write(root, f, body());
          changed = [f];
        } else if (op < 0.55) {
          const f = `${pick(dirs)}/f${step}.ts`;
          write(root, f, body());
          changed = [f];
        } else if (op < 0.65 && files.length > 1) {
          const f = pick(files);
          rmSync(path.join(root, f));
          changed = [f];
        } else if (op < 0.72 && files.length > 1) {
          const from = pick(files);
          const to = `${pick(dirs)}/moved${step}.ts`;
          mkdirSync(path.dirname(path.join(root, to)), { recursive: true });
          renameSync(path.join(root, from), path.join(root, to));
          changed = [from, to];
        } else if (op < 0.78) {
          // A whole folder appears at once; a watcher may report only the folder.
          const dir = `src/pkg${step}`;
          write(root, `${dir}/x.ts`, body());
          write(root, `${dir}/inner/y.ts`, body());
          changed = [dir];
        } else if (op < 0.84) {
          const dir = pick(["src/feature", "src/ui", "src/feature/deep"]);
          rmSync(path.join(root, dir), { recursive: true, force: true });
          changed = [dir];
        } else if (op < 0.9) {
          const f = pick([
            "src/tmp/ignored.ts",
            "src/node_modules/x/index.ts",
            "src/trace.log",
            "dist/out.ts",
          ]);
          write(root, f, body());
          changed = [f];
        } else if (op < 0.95) {
          write(root, "src/lib/data.json", `{ "x": ${step} }\n`);
          changed = ["src/lib/data.json"];
        } else {
          const target = pick(["src/*", "src/lib/*"]);
          write(
            root,
            "tsconfig.json",
            JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { "@/*": [target] } } }),
          );
          changed = ["tsconfig.json"];
        }
        const before = g.graph;
        const u = await g.update(changed);
        scopes[u.scope]++;
        await expectFresh(g, root);
        expectConsistentDiff(before, u.graph, u.diff!);
      }
      // The sequence must exercise the incremental paths, not only full rebuilds.
      expect(scopes.edits).toBeGreaterThan(0);
      expect(scopes.files).toBeGreaterThan(0);
    },
  );
});
