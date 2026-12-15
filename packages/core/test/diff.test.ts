import { describe, expect, it } from "vitest";
import { diffGraphs, isEmptyGraphDiff, type GraphDiff } from "../src/graph/diff";
import { formatGraphDiff } from "../src/graph/formatDiff";
import { EdgeFlags, FileFlags, type RepoGraph } from "../src/graph/types";
import { analyzeTree } from "./helpers";

type Tree = Record<string, string | object>;

const BASE: Tree = {
  "package.json": { name: "app", main: "src/index.ts" },
  "src/index.ts": 'import { a } from "./a";\nimport { b } from "./b";\nexport const x = a + b;\n',
  "src/a.ts": "export const a = 1;\n",
  "src/b.ts": 'import type { T } from "./types";\nexport const b: T = 2;\n',
  "src/types.ts": "export type T = number;\n",
};

async function diffOf(before: Tree, after: Tree): Promise<{ diff: GraphDiff; a: RepoGraph; b: RepoGraph }> {
  const [a, b] = await Promise.all([analyzeTree(before), analyzeTree(after)]);
  return { diff: diffGraphs(a, b), a, b };
}

/** A copy of the tree without these paths. */
function without(tree: Tree, ...remove: string[]): Tree {
  return Object.fromEntries(Object.entries(tree).filter(([k]) => !remove.includes(k)));
}

const paths = (xs: Array<{ path: string }>) => xs.map((x) => x.path);
const edges = (xs: Array<{ from: string; to: string }>) => xs.map((e) => `${e.from} -> ${e.to}`);

describe("diffGraphs (RM-1803)", () => {
  it("is empty for the same graph and for two analyses of the same tree", async () => {
    const { diff, a } = await diffOf(BASE, BASE);
    expect(isEmptyGraphDiff(diff)).toBe(true);
    expect(isEmptyGraphDiff(diffGraphs(a, a))).toBe(true);
    expect(formatGraphDiff(diff)).toBe("No structural changes.");
  });

  it("reports added, removed and changed files", async () => {
    const { diff } = await diffOf(BASE, {
      ...without(BASE, "src/types.ts"),
      "src/a.ts": "export const a = 1;\nexport const a2 = 2;\n",
      "src/c.ts": 'import { a } from "./a";\nexport const c = a;\n',
      "src/b.ts": "export const b = 2;\n",
    });
    expect(paths(diff.files.added)).toEqual(["src/c.ts"]);
    expect(paths(diff.files.removed)).toEqual(["src/types.ts"]);
    const a = diff.files.changed.find((c) => c.path === "src/a.ts")!;
    expect(a.changed).toEqual(expect.arrayContaining(["loc", "bytes"]));
    expect(a.after.loc - a.before.loc).toBe(1);
  });

  it("shows a rename as a removed file plus an added one", async () => {
    const renamed: Tree = { ...without(BASE, "src/a.ts"), "src/alpha.ts": BASE["src/a.ts"]! };
    renamed["src/index.ts"] =
      'import { a } from "./alpha";\nimport { b } from "./b";\nexport const x = a + b;\n';
    const { diff } = await diffOf(BASE, renamed);
    expect(paths(diff.files.removed)).toEqual(["src/a.ts"]);
    expect(paths(diff.files.added)).toEqual(["src/alpha.ts"]);
    expect(edges(diff.edges.removed)).toEqual(["src/index.ts -> src/a.ts"]);
    expect(edges(diff.edges.added)).toEqual(["src/index.ts -> src/alpha.ts"]);
  });

  it("reports edges added, removed, and changed in kind", async () => {
    const { diff } = await diffOf(BASE, {
      ...BASE,
      "src/a.ts": 'import { b } from "./b";\nexport const a = b;\n',
      "src/b.ts": 'import { T } from "./types";\nexport const b: T = 2;\n',
      "src/index.ts": 'import { a } from "./a";\nexport const x = a;\n',
    });
    expect(edges(diff.edges.added)).toEqual(["src/a.ts -> src/b.ts"]);
    expect(edges(diff.edges.removed)).toEqual(["src/index.ts -> src/b.ts"]);
    expect(diff.edges.changed).toHaveLength(1);
    const change = diff.edges.changed[0]!;
    expect(edges([change])).toEqual(["src/b.ts -> src/types.ts"]);
    expect(change.before & EdgeFlags.TYPE_ONLY).toBeTruthy();
    expect(change.after & EdgeFlags.TYPE_ONLY).toBeFalsy();
  });

  it("reports packages and package imports", async () => {
    const before = { ...BASE, "src/a.ts": 'import "zod";\nexport const a = 1;\n' };
    const { diff } = await diffOf(before, {
      ...BASE,
      "src/a.ts": 'import "node:fs";\nexport const a = 1;\n',
      "src/b.ts": 'import "zod";\nexport const b = 2;\n',
    });
    expect(diff.packages.added).toEqual([{ name: "node:fs", kind: "builtin" }]);
    expect(diff.packages.removed).toEqual([]);
    expect(diff.packageEdges.added.map((e) => `${e.from} -> ${e.package}`)).toEqual([
      "src/a.ts -> node:fs",
      "src/b.ts -> zod",
    ]);
    expect(diff.packageEdges.removed.map((e) => `${e.from} -> ${e.package}`)).toEqual(["src/a.ts -> zod"]);
  });

  it("reports cycles introduced, grown, merged and resolved", async () => {
    const cyc = (from: string, ...to: string[]) =>
      to.map((t) => `import "./${t}";\n`).join("") + `export const ${from} = 1;\n`;
    const base: Tree = { "package.json": { name: "c", main: "src/a.ts" } };
    const before: Tree = {
      ...base,
      "src/a.ts": cyc("a", "b"),
      "src/b.ts": cyc("b", "a"),
      "src/c.ts": cyc("c", "d"),
      "src/d.ts": cyc("d", "c"),
      "src/e.ts": cyc("e", "f"),
      "src/f.ts": cyc("f", "e"),
      "src/g.ts": cyc("g", "h"),
      "src/h.ts": cyc("h"),
    };
    const after: Tree = {
      ...before,
      // a ↔ b and c ↔ d merge through b → c and d → a.
      "src/b.ts": cyc("b", "a", "c"),
      "src/d.ts": cyc("d", "c", "a"),
      // e ↔ f is resolved.
      "src/f.ts": cyc("f"),
      // g ↔ h is new.
      "src/h.ts": cyc("h", "g"),
    };
    const { diff } = await diffOf(before, after);
    expect(diff.cycles.introduced).toEqual([["src/g.ts", "src/h.ts"]]);
    expect(diff.cycles.resolved).toEqual([["src/e.ts", "src/f.ts"]]);
    const merged = ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts"];
    expect(diff.cycles.changed).toEqual([
      { before: ["src/a.ts", "src/b.ts"], after: merged },
      { before: ["src/c.ts", "src/d.ts"], after: merged },
    ]);
    // Reversed, the merged cycle splits: both halves pair with it, nothing is "introduced".
    const back = diffGraphs(
      ...((await Promise.all([analyzeTree(after), analyzeTree(before)])) as [RepoGraph, RepoGraph]),
    );
    expect(back.cycles.introduced).toEqual([["src/e.ts", "src/f.ts"]]);
    expect(back.cycles.resolved).toEqual([["src/g.ts", "src/h.ts"]]);
    expect(back.cycles.changed.map((c) => c.after)).toEqual([
      ["src/a.ts", "src/b.ts"],
      ["src/c.ts", "src/d.ts"],
    ]);
  });

  it("reports entry points and file flags", async () => {
    const { diff } = await diffOf(BASE, {
      ...BASE,
      "package.json": { name: "app", main: "src/index.ts", bin: { tool: "src/cli.ts" } },
      "src/cli.ts": "export const cli = 1;\n",
    });
    expect(diff.entryPoints.added).toEqual([{ path: "src/cli.ts", reasons: ["package-bin"] }]);
    expect(diff.entryPoints.removed).toEqual([]);
    expect(diff.files.added[0]!.flags & FileFlags.ENTRY).toBeTruthy();
  });

  it("reports broken imports appearing and being fixed", async () => {
    const broken = { ...BASE, "src/a.ts": 'import "./missing";\nexport const a = 1;\n' };
    const { diff } = await diffOf(BASE, broken);
    expect(diff.unresolved.added).toEqual([
      { path: "src/a.ts", specifier: "./missing", code: "UNRESOLVED_RELATIVE" },
    ]);
    const { diff: fixed } = await diffOf(broken, BASE);
    expect(fixed.unresolved.removed).toEqual(diff.unresolved.added);
  });

  it("is the mirror image when the graphs are swapped", async () => {
    const after = {
      ...BASE,
      "src/c.ts": 'import "./a";\nimport "lodash";\n',
      "src/a.ts": 'import "./missing";\nexport const a = 1;\n',
    };
    const { diff, a, b } = await diffOf(BASE, after);
    const back = diffGraphs(b, a);
    expect(back.files.added).toEqual(diff.files.removed);
    expect(back.files.removed).toEqual(diff.files.added);
    expect(back.edges.added).toEqual(diff.edges.removed);
    expect(back.packages.removed).toEqual(diff.packages.added);
    expect(back.unresolved.removed).toEqual(diff.unresolved.added);
    expect(back.files.changed.map((c) => [c.before, c.after])).toEqual(
      diff.files.changed.map((c) => [c.after, c.before]),
    );
  });
});

describe("formatGraphDiff (RM-1803)", () => {
  it("lists the most important changes first", async () => {
    const { diff } = await diffOf(BASE, {
      ...BASE,
      "src/a.ts": 'import "./index";\nimport "./missing";\nexport const a = 1;\n',
      "src/new.ts": "export const n = 1;\n",
    });
    const text = formatGraphDiff(diff);
    const lines = text.split("\n");
    expect(lines[0]).toMatch(
      /^Graph changes: files \+1 -0 ~\d+ · imports \+1 -0 · 1 new cycle · 1 broken import/,
    );
    const order = ["New cycles", "Broken imports", "Files added", "Imports added", "Files changed"].map((t) =>
      lines.findIndex((l) => l.startsWith(`${t} (`)),
    );
    expect(order.every((i) => i > 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    expect(text).toContain('  src/a.ts: "./missing" (UNRESOLVED_RELATIVE)');
    expect(text).toContain("  src/a.ts ↔ src/index.ts");
  });

  it("doesn't call imports it can't follow broken", async () => {
    const { diff } = await diffOf(BASE, {
      ...BASE,
      "src/a.ts": "export const load = (n: string) => import(`./pages/${n}`);\n",
    });
    const text = formatGraphDiff(diff);
    expect(text).not.toContain("Broken imports");
    expect(text).toContain("Imports RepoMind can't follow (new) (1):");
    expect(text.split("\n")[0]).toContain("1 unfollowable");
  });

  it("stays within the line budget", async () => {
    const many: Tree = { ...BASE };
    for (let i = 0; i < 80; i++) many[`src/gen/f${i}.ts`] = `import "../a";\nimport "./missing${i}";\n`;
    const { diff } = await diffOf(BASE, many);
    for (const maxLines of [3, 10, 60]) {
      const lines = formatGraphDiff(diff, { maxLines }).split("\n");
      expect(lines.length).toBeLessThanOrEqual(maxLines);
      expect(lines.at(-1)).toMatch(/not shown|more$/);
    }
    const text = formatGraphDiff(diff);
    expect(text).toContain("Broken imports (80):");
    expect(text).toMatch(/… \d+ more/);
  });
});
