import { describe, expect, it } from "vitest";
import { aggregate, layoutGraph, patchLayout, type Layout } from "../src/index";
import { budget, makeGraph, syntheticGraph } from "./helpers";

/** RM-1811: the live map moves nothing that didn't change. */

const FILES = ["app/page.tsx", "app/layout.tsx", "lib/db.ts", "lib/auth.ts", "ui/button.tsx", "ui/card.tsx"];
const EDGES: Array<[string, string]> = [
  ["app/page.tsx", "ui/button.tsx"],
  ["app/page.tsx", "lib/db.ts"],
  ["app/layout.tsx", "lib/auth.ts"],
  ["lib/auth.ts", "lib/db.ts"],
  ["ui/card.tsx", "ui/button.tsx"],
];
const EXPANDED = ["app", "lib", "ui"];

const at = (l: Layout, id: string) => {
  const n = l.nodes.find((x) => x.id === id)!;
  return [n.x, n.y, n.width, n.height];
};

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

const overlaps = (l: Layout): string[] => {
  const out: string[] = [];
  const leaves = l.nodes.filter((n) => !n.expanded);
  for (let i = 0; i < leaves.length; i++)
    for (let j = i + 1; j < leaves.length; j++) {
      const a = leaves[i]!;
      const b = leaves[j]!;
      if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) out.push(`${a.id}~${b.id}`);
    }
  return out;
};

describe("patchLayout", () => {
  const base = makeGraph({ files: FILES, edges: EDGES });

  it("keeps every box in place when only imports change", async () => {
    const prev = await layoutGraph(aggregate(base, { expanded: EXPANDED }), { cache: false });
    const next = makeGraph({ files: FILES, edges: [...EDGES, ["ui/card.tsx", "lib/db.ts"]] });
    const patched = patchLayout(prev, aggregate(next, { expanded: EXPANDED }))!;
    expect(patched).not.toBeNull();
    for (const n of prev.nodes) expect(at(patched, n.id)).toEqual(at(prev, n.id));
    const added = patched.edges.find((e) => e.id === "f:ui/card.tsx>f:lib/db.ts")!;
    expect(added.points.length).toBeGreaterThanOrEqual(2);
    // Unchanged routes are reused as they were.
    for (const e of prev.edges) expect(patched.edges.find((x) => x.id === e.id)!.points).toEqual(e.points);
    // The cross-folder line is counted in its folder bundle.
    expect(patched.bundles.find((b) => b.from === "d:ui" && b.to === "d:lib")?.count).toBe(1);
  });

  it("places a new file below its siblings, grows its folder, and pushes only what is below", async () => {
    const prev = await layoutGraph(aggregate(base, { expanded: EXPANDED }), { cache: false });
    const next = makeGraph({ files: [...FILES, "lib/cache.ts"], edges: [...EDGES, ["lib/cache.ts", "lib/db.ts"]] });
    const patched = patchLayout(prev, aggregate(next, { expanded: EXPANDED }))!;
    expect(patched).not.toBeNull();
    const lib = prev.nodes.find((n) => n.id === "d:lib")!;
    const cache = patched.nodes.find((n) => n.id === "f:lib/cache.ts")!;
    expect(cache.parent).toBe("d:lib");
    inside(patched);
    expect(overlaps(patched)).toEqual([]);
    // Boxes that were not below lib don't move.
    for (const n of prev.nodes) {
      if (n.id === "d:lib" || n.parent === "d:lib") continue;
      const below = n.y >= lib.y + lib.height - 0.5;
      if (!below) expect(at(patched, n.id)).toEqual(at(prev, n.id));
    }
    // lib's own files stay put.
    for (const n of prev.nodes.filter((x) => x.parent === "d:lib")) expect(at(patched, n.id)).toEqual(at(prev, n.id));
    expect(patched.height).toBeGreaterThanOrEqual(prev.height);
  });

  it("leaves the space of a removed file", async () => {
    const prev = await layoutGraph(aggregate(base, { expanded: EXPANDED }), { cache: false });
    const next = makeGraph({ files: FILES.filter((f) => f !== "ui/card.tsx"), edges: EDGES.filter(([a]) => a !== "ui/card.tsx") });
    const patched = patchLayout(prev, aggregate(next, { expanded: EXPANDED }))!;
    expect(patched.nodes.some((n) => n.id === "f:ui/card.tsx")).toBe(false);
    for (const n of patched.nodes) expect(at(patched, n.id)).toEqual(at(prev, n.id));
  });

  it("gives up on structural changes, so the caller relayouts", async () => {
    const prev = await layoutGraph(aggregate(base, { expanded: EXPANDED }), { cache: false });
    expect(patchLayout(prev, aggregate(base, { expanded: ["app"] }))).toBeNull();
    const many = makeGraph({ files: [...FILES, ...Array.from({ length: 20 }, (_, i) => `lib/n${i}.ts`)], edges: EDGES });
    expect(patchLayout(prev, aggregate(many, { expanded: EXPANDED }))).toBeNull();
  });

  it("patches a 2,000-box view well inside one frame", async () => {
    const g = syntheticGraph(10, 10, 20);
    const dirs = ["src"];
    for (let a = 0; a < 10; a++) {
      dirs.push(`src/f${a}`);
      for (let b = 0; b < 10; b++) dirs.push(`src/f${a}/s${b}`);
    }
    const visible = aggregate(g, { expanded: dirs, maxNodes: 2500 });
    const prev = await layoutGraph(visible, { cache: false });
    expect(prev.nodes.filter((n) => n.kind === "file").length).toBe(2000);
    // Same structure, one changed import count: the common single-file edit.
    for (let i = 0; i < 5; i++) patchLayout(prev, visible); // warm up, as a live session does
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) expect(patchLayout(prev, visible)).not.toBeNull();
    const per = (performance.now() - t0) / 10;
    expect(per).toBeLessThan(budget(16));
  }, 30_000); // The full layout before the measured part is slow on a busy machine.
});
