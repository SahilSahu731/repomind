import { describe, expect, it } from "vitest";
import {
  aggregate,
  clearLayoutCache,
  elbow,
  layoutGraph,
  structuralKey,
  textWidth,
  truncateMiddle,
  type Layout,
} from "../src/index";
import { budget, makeGraph, syntheticGraph } from "./helpers";

const geometry = (l: Layout): string =>
  JSON.stringify([l.width, l.height, l.nodes.map((n) => [n.id, n.x, n.y, n.width, n.height]), l.edges.map((e) => e.points)]);

const inside = (l: Layout): void => {
  const byId = new Map(l.nodes.map((n) => [n.id, n]));
  for (const n of l.nodes) {
    if (!n.parent) continue;
    const p = byId.get(n.parent)!;
    expect(n.x).toBeGreaterThanOrEqual(p.x);
    expect(n.y).toBeGreaterThanOrEqual(p.y);
    expect(n.x + n.width).toBeLessThanOrEqual(p.x + p.width + 0.5);
    expect(n.y + n.height).toBeLessThanOrEqual(p.y + p.height + 0.5);
  }
};

describe("layoutGraph", () => {
  const g = makeGraph({
    files: ["app/page.tsx", "app/layout.tsx", "lib/db.ts", "lib/auth.ts", "ui/button.tsx", "ui/card.tsx"],
    edges: [
      ["app/page.tsx", "ui/button.tsx"],
      ["app/page.tsx", "lib/db.ts"],
      ["app/layout.tsx", "lib/auth.ts"],
      ["lib/auth.ts", "lib/db.ts"],
      ["ui/card.tsx", "ui/button.tsx"],
    ],
    packages: [["lib/db.ts", "pg"]],
  });

  it("gives the same coordinates across 10 runs", async () => {
    const v = aggregate(g, { expanded: ["app", "lib"] });
    const first = geometry(await layoutGraph(v, { cache: false }));
    for (let i = 0; i < 9; i++) expect(geometry(await layoutGraph(v, { cache: false }))).toBe(first);
  });

  it("sizes nodes from the design system and keeps children inside their folders", async () => {
    const l = await layoutGraph(aggregate(g, { expanded: ["app", "lib"] }), { cache: false });
    const file = l.nodes.find((n) => n.id === "f:lib/db.ts")!;
    expect([file.width, file.height]).toEqual([180, 44]);
    const group = l.nodes.find((n) => n.id === "d:ui")!;
    expect(group.width).toBeGreaterThanOrEqual(160);
    expect(group.height).toBe(56);
    inside(l);
    for (const e of l.edges) expect(e.points.length).toBeGreaterThanOrEqual(2);
  });

  it("lays out left to right or top to bottom", async () => {
    const v = aggregate(g, { expanded: [] });
    const right = await layoutGraph(v, { direction: "RIGHT", cache: false });
    const down = await layoutGraph(v, { direction: "DOWN", cache: false });
    const pos = (l: Layout, id: string) => l.nodes.find((n) => n.id === id)!;
    // app imports ui: app comes first along the flow.
    expect(pos(right, "d:app").x).toBeLessThan(pos(right, "d:ui").x);
    expect(pos(down, "d:app").y).toBeLessThan(pos(down, "d:ui").y);
  });

  it("produces the same geometry in separate mode on every run, with every edge drawn", async () => {
    const v = aggregate(g, { expanded: ["app", "lib", "ui"] });
    const a = await layoutGraph(v, { hierarchy: "separate", cache: false });
    const b = await layoutGraph(v, { hierarchy: "separate", cache: false });
    expect(geometry(a)).toBe(geometry(b));
    inside(a);
    for (const e of a.edges) expect(e.points.length).toBeGreaterThanOrEqual(2);
  });

  it("bundles imports between folders into one routed edge per pair of folders, with counts", async () => {
    const v = aggregate(g, { expanded: ["app", "lib", "ui"] });
    const l = await layoutGraph(v, { hierarchy: "separate", cache: false });
    // Within lib: routed by ELK. Across folders: drawn only on demand, carried by bundles.
    expect(l.edges.find((e) => e.id === "f:lib/auth.ts>f:lib/db.ts")!.routed).toBeUndefined();
    expect(l.edges.find((e) => e.id === "f:app/page.tsx>f:lib/db.ts")!.routed).toBe(false);
    const appToLib = l.bundles.find((b) => b.from === "d:app" && b.to === "d:lib")!;
    expect(appToLib.count).toBe(2);
    expect([...appToLib.members].sort()).toEqual(["f:app/layout.tsx>f:lib/auth.ts", "f:app/page.tsx>f:lib/db.ts"]);
    expect(appToLib.points.length).toBeGreaterThanOrEqual(2);
    expect(l.bundles.find((b) => b.from === "d:app" && b.to === "d:ui")!.count).toBe(1);
    // Every cross-folder import belongs to exactly one bundle.
    const crossing = l.edges.filter((e) => e.routed === false).map((e) => e.id).sort();
    expect(l.bundles.flatMap((b) => b.members).sort()).toEqual(crossing);
    // Collapsed folders need no bundles: their edges are routed directly.
    const flat = await layoutGraph(aggregate(g, { expanded: [] }), { hierarchy: "separate", cache: false });
    expect(flat.bundles).toEqual([]);
    expect(flat.edges.every((e) => e.routed === undefined)).toBe(true);
  });

  it("reuses cached geometry for the same structure but returns the current node data", async () => {
    clearLayoutCache();
    const v1 = aggregate(g, { expanded: ["app"] });
    const l1 = await layoutGraph(v1);
    const v2 = structuredClone(v1);
    v2.nodes[0]!.cycle = !v2.nodes[0]!.cycle;
    const l2 = await layoutGraph(v2);
    expect(geometry(l2)).toBe(geometry(l1));
    expect(l2.nodes[0]!.cycle).toBe(v2.nodes[0]!.cycle);
    expect(structuralKey(v1, "RIGHT")).not.toBe(structuralKey(v1, "DOWN"));
  });

  it("lays out 300 visible nodes within budget (05 §4.2: 500 ms)", async () => {
    const v = aggregate(syntheticGraph(12, 5, 6), { initialItems: 300 });
    expect(v.nodes.length).toBeGreaterThanOrEqual(250);
    await layoutGraph(aggregate(syntheticGraph(2, 2, 2)), { cache: false }); // warm up ELK
    const start = performance.now();
    await layoutGraph(v, { cache: false });
    expect(performance.now() - start).toBeLessThan(budget(500));
  });

  it("lays out a 40-box embed within budget (05 §4.2: 150 ms)", async () => {
    const v = aggregate(syntheticGraph(8, 5, 6), { initialItems: 40 });
    await layoutGraph(aggregate(syntheticGraph(2, 2, 2)), { cache: false });
    const start = performance.now();
    await layoutGraph(v, { cache: false });
    expect(performance.now() - start).toBeLessThan(budget(150));
  });
});

describe("elbow", () => {
  it("connects boxes forward with an orthogonal path", () => {
    const pts = elbow({ x: 0, y: 0, width: 100, height: 40 }, { x: 200, y: 100, width: 100, height: 40 }, "RIGHT");
    expect(pts).toEqual([
      [100, 20],
      [150, 20],
      [150, 120],
      [200, 120],
    ]);
    for (let i = 1; i < pts.length; i++)
      expect(pts[i]![0] === pts[i - 1]![0] || pts[i]![1] === pts[i - 1]![1]).toBe(true);
  });

  it("routes backward edges around and works top to bottom", () => {
    const back = elbow({ x: 300, y: 0, width: 100, height: 40 }, { x: 0, y: 0, width: 100, height: 40 }, "RIGHT");
    expect(back[0]).toEqual([400, 20]);
    expect(back.at(-1)).toEqual([100, 20]);
    const down = elbow({ x: 0, y: 0, width: 100, height: 40 }, { x: 0, y: 100, width: 100, height: 40 }, "DOWN");
    expect(down).toEqual([
      [50, 40],
      [50, 100],
    ]);
  });
});

describe("text measurement", () => {
  it("truncates in the middle and keeps the file name end", () => {
    const style = { size: 13 };
    const long = "packages/very-long-package-name/src/components/SomethingQuiteLong.tsx";
    const cut = truncateMiddle(long, 150, style);
    expect(textWidth(cut, style)).toBeLessThanOrEqual(150);
    expect(cut).toContain("…");
    expect(cut.endsWith(".tsx")).toBe(true);
    expect(truncateMiddle("short.ts", 150, style)).toBe("short.ts");
  });
});
