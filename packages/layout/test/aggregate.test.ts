import { EdgeFlags } from "@repomind/core";
import { describe, expect, it } from "vitest";
import { aggregate, visibleItemCount, type VisibleGraph } from "../src/index";
import { makeGraph, syntheticGraph } from "./helpers";

const ids = (v: VisibleGraph): string[] => v.nodes.map((n) => n.id);
const node = (v: VisibleGraph, id: string) => v.nodes.find((n) => n.id === id);
const edge = (v: VisibleGraph, id: string) => v.edges.find((e) => e.id === id);

describe("folder tree", () => {
  it("merges folders that only contain one folder into one box", () => {
    const g = makeGraph({ files: ["src/app/a.ts", "src/app/b.ts", "lib/x.ts", "lib/y/z.ts"] });
    const v = aggregate(g, { expanded: [] });
    expect(ids(v)).toEqual(["d:lib", "d:src/app"]);
    expect(node(v, "d:src/app")!.label).toBe("src/app");
    // Expanding either name of the merged chain expands the box.
    expect(ids(aggregate(g, { expanded: ["src"] }))).toContain("f:src/app/a.ts");
    expect(ids(aggregate(g, { expanded: ["src/app"] }))).toContain("f:src/app/a.ts");
  });

  it("labels nested boxes relative to their parent and gives the parent path to files", () => {
    const g = makeGraph({ files: ["src/a.ts", "src/ui/forms/x.ts", "src/ui/forms/y.ts", "src/ui/z.ts"] });
    const v = aggregate(g, { expanded: ["src", "src/ui"] });
    expect(node(v, "d:src/ui")).toMatchObject({ label: "ui", parent: "d:src", expanded: true });
    expect(node(v, "d:src/ui/forms")).toMatchObject({ label: "forms", parent: "d:src/ui", expanded: false, count: 2 });
    expect(node(v, "f:src/ui/z.ts")).toMatchObject({ label: "z.ts", sublabel: "src/ui", parent: "d:src/ui" });
  });

  it("assigns palette slots to top-level folders by size, and nested folders inherit them", () => {
    const g = makeGraph({
      files: ["big/1.ts", "big/2.ts", "big/3.ts", "big/n/4.ts", "mid/1.ts", "mid/2.ts", "small/1.ts", "root.ts"],
    });
    const v = aggregate(g, { expanded: ["big"] });
    expect(node(v, "d:big")!.color).toBe(0);
    expect(node(v, "d:mid")!.color).toBe(1);
    expect(node(v, "d:small")!.color).toBe(2);
    expect(node(v, "d:big/n")!.color).toBe(0);
    expect(node(v, "f:root.ts")!.color).toBe(-1);
  });
});

describe("initial view", () => {
  it("shows every file when there are fewer than the target", () => {
    const g = makeGraph({ files: ["a/b/c.ts", "a/b/d.ts", "a/e.ts", "f.ts"] });
    const v = aggregate(g);
    expect(v.nodes.filter((n) => n.kind === "file")).toHaveLength(4);
  });

  it("expands as deep as it can while staying at or under 60 items", () => {
    const g = syntheticGraph(6, 5, 8); // 6 folders × 5 subfolders × 8 files = 240 files
    const v = aggregate(g);
    const items = visibleItemCount(v);
    expect(items).toBeLessThanOrEqual(60);
    expect(items).toBeGreaterThanOrEqual(40);
  });

  it("honors a custom target", () => {
    const g = syntheticGraph(6, 5, 8);
    expect(visibleItemCount(aggregate(g, { initialItems: 20 }))).toBeLessThanOrEqual(20);
  });

  it("counts the Packages box as one item", () => {
    const files = Array.from({ length: 60 }, (_, i) => `f${String(i).padStart(2, "0")}.ts`);
    const g = makeGraph({ files: files.map((f) => `src/${f}`), packages: [["src/f00.ts", "react"]] });
    const v = aggregate(g);
    // 60 files + Packages would be 61, so src stays collapsed.
    expect(ids(v)).toEqual(["d:src", "p:*"]);
  });
});

describe("visibility and filters", () => {
  it("hides tests, stories, and config by default and counts them", () => {
    const g = makeGraph({
      files: ["a.ts", ["a.test.ts", "test"], ["a.stories.tsx", "story"], ["vite.config.ts", "config"]],
    });
    const v = aggregate(g);
    expect(ids(v)).toEqual(["f:a.ts"]);
    expect(v.hiddenFiles).toBe(3);
    const all = aggregate(g, { hide: { tests: false, stories: false, config: false } });
    expect(all.nodes).toHaveLength(4);
    expect(all.hiddenFiles).toBe(0);
  });

  it("only shows files whose folders are all expanded", () => {
    const g = makeGraph({ files: ["a/b/1.ts", "a/b/2.ts", "a/3.ts", "c/4.ts", "c/5.ts"] });
    const v = aggregate(g, { expanded: ["a/b"] }); // a is collapsed, so a/b doesn't matter
    expect(ids(v)).toEqual(["d:a", "d:c"]);
    expect(v.expanded).toEqual([]);
  });

  it("drops type-only edges when asked", () => {
    const g = makeGraph({
      files: ["a.ts", "b.ts", "c.ts"],
      edges: [
        ["a.ts", "b.ts", EdgeFlags.STATIC | EdgeFlags.TYPE_ONLY],
        ["a.ts", "c.ts"],
      ],
    });
    expect(aggregate(g).edges.map((e) => e.id)).toEqual(["f:a.ts>f:b.ts", "f:a.ts>f:c.ts"]);
    expect(aggregate(g, { hide: { typeOnlyEdges: true } }).edges.map((e) => e.id)).toEqual(["f:a.ts>f:c.ts"]);
  });
});

describe("focus mode", () => {
  const g = makeGraph({
    files: ["a/1.ts", "a/2.ts", "b/3.ts", "b/4.ts", "c/5.ts"],
    edges: [
      ["a/1.ts", "b/3.ts"],
      ["b/3.ts", "b/4.ts"],
      ["b/4.ts", "c/5.ts"],
      ["a/2.ts", "a/1.ts"],
    ],
  });

  it("shows files within depth of the focus, in both directions", () => {
    const v = aggregate(g, { focus: "b/3.ts", depth: 1 });
    expect(v.nodes.filter((n) => n.kind === "file").map((n) => n.path)).toEqual(["a/1.ts", "b/3.ts", "b/4.ts"]);
    const deeper = aggregate(g, { focus: "b/3.ts", depth: 2 });
    expect(deeper.nodes.filter((n) => n.kind === "file")).toHaveLength(5);
  });

  it("accepts a folder as the focus", () => {
    const v = aggregate(g, { focus: "c", depth: 1 });
    expect(v.nodes.filter((n) => n.kind === "file").map((n) => n.path)).toEqual(["b/4.ts", "c/5.ts"]);
  });
});

describe("edges", () => {
  it("lifts edges to the nearest visible box and merges them with a count and flag union", () => {
    const g = makeGraph({
      files: ["ui/a.ts", "ui/b.ts", "lib/c.ts", "lib/d.ts", "main.ts"],
      edges: [
        ["ui/a.ts", "lib/c.ts", EdgeFlags.STATIC],
        ["ui/b.ts", "lib/d.ts", EdgeFlags.DYNAMIC],
        ["ui/a.ts", "ui/b.ts"], // inside one box: dropped
        ["main.ts", "ui/a.ts"],
      ],
    });
    const v = aggregate(g, { expanded: [] });
    expect(v.edges.map((e) => e.id)).toEqual(["d:ui>d:lib", "f:main.ts>d:ui"]);
    expect(edge(v, "d:ui>d:lib")).toMatchObject({
      count: 2,
      flags: EdgeFlags.STATIC | EdgeFlags.DYNAMIC,
      typeOnly: false,
      dynamicOnly: false,
    });
  });

  it("marks type-only and dynamic-only edges only when every merged edge is", () => {
    const g = makeGraph({
      files: ["x/a.ts", "x/b.ts", "y/c.ts", "z/d.ts"],
      edges: [
        ["x/a.ts", "y/c.ts", EdgeFlags.STATIC | EdgeFlags.TYPE_ONLY],
        ["x/b.ts", "y/c.ts", EdgeFlags.STATIC | EdgeFlags.TYPE_ONLY],
        ["x/a.ts", "z/d.ts", EdgeFlags.DYNAMIC],
      ],
    });
    const v = aggregate(g, { expanded: [] });
    expect(edge(v, "d:x>d:y")).toMatchObject({ typeOnly: true, count: 2 });
    expect(edge(v, "d:x>d:z")).toMatchObject({ dynamicOnly: true, typeOnly: false });
  });

  it("marks cycle edges and the folders that hold cycle files", () => {
    const g = makeGraph({
      files: ["a/1.ts", "a/2.ts", "b/3.ts"],
      edges: [
        ["a/1.ts", "a/2.ts"],
        ["a/2.ts", "a/1.ts"],
        ["a/1.ts", "b/3.ts"],
      ],
      cycles: [["a/1.ts", "a/2.ts"]],
    });
    const open = aggregate(g, { expanded: ["a"] });
    expect(edge(open, "f:a/1.ts>f:a/2.ts")!.cycle).toBe(true);
    expect(edge(open, "f:a/1.ts>d:b")!.cycle).toBe(false);
    expect(node(open, "f:a/1.ts")!.cycle).toBe(true);
    expect(node(aggregate(g, { expanded: [] }), "d:a")!.cycle).toBe(true);
  });
});

describe("packages", () => {
  const files = ["a.ts", "b.ts"];
  const pkgs: Array<[string, string]> = [];
  for (let i = 0; i < 35; i++) pkgs.push(["a.ts", `pkg-${String(i).padStart(2, "0")}`]);
  pkgs.push(["b.ts", "pkg-34"], ["b.ts", "pkg-33"]);
  const g = makeGraph({ files, packages: pkgs });

  it("shows one Packages box by default", () => {
    const v = aggregate(g);
    expect(node(v, "p:*")).toMatchObject({ kind: "packages", count: 35, expanded: false });
    expect(edge(v, "f:a.ts>p:*")!.count).toBe(35);
  });

  it("when expanded, shows the top 30 by importers and folds the rest into +N more", () => {
    const v = aggregate(g, { packagesExpanded: true });
    const shown = v.nodes.filter((n) => n.kind === "package").map((n) => n.label);
    expect(shown).toHaveLength(30);
    expect(shown.slice(0, 2)).toEqual(["pkg-33", "pkg-34"]); // two importers each
    expect(node(v, "p:+more")).toMatchObject({ label: "+5 more", parent: "p:*" });
    expect(v.morePackages).toBe(5);
    expect(edge(v, "f:a.ts>p:+more")!.count).toBe(5);
  });

  it("can hide packages entirely", () => {
    expect(ids(aggregate(g, { hide: { packages: true } }))).toEqual(["f:a.ts", "f:b.ts"]);
  });
});

describe("node cap", () => {
  it("collapses the biggest expanded folders until the view fits, and reports them", () => {
    const g = syntheticGraph(4, 4, 20); // 320 files
    const everything = ["src"];
    for (let a = 0; a < 4; a++) {
      everything.push(`src/f${a}`);
      for (let b = 0; b < 4; b++) everything.push(`src/f${a}/s${b}`);
    }
    const v = aggregate(g, { expanded: everything, maxNodes: 100 });
    expect(v.nodes.length).toBeLessThanOrEqual(100);
    expect(v.autoCollapsed.length).toBeGreaterThan(0);
    for (const p of v.autoCollapsed) expect(v.expanded).not.toContain(p);
  });

  it("leaves views under the cap alone", () => {
    const g = syntheticGraph(2, 2, 3);
    expect(aggregate(g, { expanded: ["src", "src/f0"] }).autoCollapsed).toEqual([]);
  });
});

describe("diff mode", () => {
  const head = makeGraph({
    files: ["a/new.ts", "a/old.ts", "b/c.ts"],
    edges: [
      ["a/new.ts", "b/c.ts"],
      ["a/old.ts", "b/c.ts"],
    ],
  });
  const diff = {
    files: { added: ["a/new.ts"], removed: ["b/gone.ts"] },
    edges: {
      added: [["a/new.ts", "b/c.ts", 1]] as Array<[string, string, number]>,
      removed: [["a/old.ts", "b/gone.ts", 1]] as Array<[string, string, number]>,
    },
    changedFiles: ["b/c.ts"],
  };

  it("marks added, removed, and changed files and keeps removed files as ghosts", () => {
    const v = aggregate(head, { mode: "diff", diff, expanded: ["a", "b"] });
    expect(node(v, "f:a/new.ts")!.diff).toBe("added");
    expect(node(v, "f:b/gone.ts")).toMatchObject({ diff: "removed" });
    expect(node(v, "f:b/gone.ts")!.file).toBeUndefined();
    expect(node(v, "f:b/c.ts")!.diff).toBe("changed");
    expect(node(v, "f:a/old.ts")!.diff).toBe("changed"); // its dependencies changed
    expect(edge(v, "f:a/new.ts>f:b/c.ts")).toMatchObject({ diff: "added", hasAdded: true });
    expect(edge(v, "f:a/old.ts>f:b/gone.ts")).toMatchObject({ diff: "removed" });
    expect(edge(v, "f:a/old.ts>f:b/c.ts")!.diff).toBeUndefined();
  });

  it("summarizes diff states on collapsed folders", () => {
    const v = aggregate(head, { mode: "diff", diff, expanded: [] });
    expect(node(v, "d:a")!.diff).toBe("changed");
    expect(edge(v, "d:a>d:b")).toMatchObject({ count: 3, hasAdded: true });
    expect(edge(v, "d:a>d:b")!.diff).toBeUndefined();
  });
});

describe("determinism", () => {
  it("gives identical output for the same input", () => {
    const g = syntheticGraph(5, 4, 6);
    expect(JSON.stringify(aggregate(g))).toBe(JSON.stringify(aggregate(g)));
    expect(JSON.stringify(aggregate(g, { packagesExpanded: true, expanded: ["src/f1"] }))).toBe(
      JSON.stringify(aggregate(g, { packagesExpanded: true, expanded: ["src/f1"] })),
    );
  });

  it("does not depend on the order of the expanded list", () => {
    const g = syntheticGraph(3, 3, 3);
    const a = aggregate(g, { expanded: ["src", "src/f0", "src/f2"] });
    const b = aggregate(g, { expanded: ["src/f2", "src", "src/f0"] });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
