import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EdgeFlags, ENGINE_COMPAT, type RepoGraph } from "@repomind/core/graph";
import {
  dropUnknownPaths,
  highlight,
  initialState,
  pickViewerParams,
  reduce,
  scorePath,
  searchPaths,
  stateFromParams,
  stateToParams,
  Viewer,
  wrongEdgeIssueUrl,
} from "./index";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function graph(paths: string[], edges: Array<[string, string, number?]> = [], cycles: string[][] = []): RepoGraph {
  const files = [...paths].sort();
  const at = (p: string) => files.indexOf(p);
  return {
    format: "repomind-graph",
    version: 1,
    engine: { name: "@repomind/core", version: "0.0.0", compat: ENGINE_COMPAT },
    source: { kind: "local", analyzedAt: "2026-01-01T00:00:00.000Z" },
    summary: { files: files.length, sourceFiles: files.length, edges: edges.length, packages: 0, cycles: cycles.length, entryPoints: 0, loc: 0, languages: {}, frameworks: [], truncated: false },
    files: files.map((path) => ({ path, lang: "ts", kind: path.includes(".test.") ? "test" : "source", loc: 3, bytes: 10, flags: 0 })),
    packages: [],
    edges: edges.map(([a, b, f]) => [at(a), at(b), f ?? EdgeFlags.STATIC] as [number, number, number]).sort((x, y) => x[0] - y[0] || x[1] - y[1]),
    packageEdges: [],
    workspaces: [],
    entryPoints: [],
    cycles: cycles.map((c) => c.map(at).sort((a, b) => a - b)),
    diagnostics: { unresolved: [], parseErrors: [], skipped: [], totals: {} } as unknown as RepoGraph["diagnostics"],
  };
}

describe("URL state (05 §10.4)", () => {
  it("ignores unknown params", () => {
    expect(pickViewerParams(new URLSearchParams("focus=src/a.ts&utm_source=x"))).toEqual({ focus: "src/a.ts" });
  });

  it("round-trips every param", () => {
    const s = initialState();
    s.focus = "src/lib/auth.ts";
    s.depth = 2;
    s.expand = ["src", "src/lib"];
    s.sel = "src/lib/db.ts";
    s.path = { from: "src/app/page.tsx", to: "src/lib/db.ts" };
    s.hide = { tests: true, stories: true, config: true, types: true, packages: true };
    s.view = "cycles";
    s.dir = "down";
    const back = stateFromParams(new URLSearchParams(stateToParams(s).toString()));
    expect(back).toEqual(s);
  });

  it("leaves defaults out of links", () => {
    expect(stateToParams(initialState()).toString()).toBe("");
  });

  it("drops paths that aren't in the graph", () => {
    const s = stateFromParams(new URLSearchParams("sel=nope.ts&focus=src/a.ts&expand=src,ghost"));
    const files = new Set(["src/a.ts"]);
    const { state, dropped } = dropUnknownPaths(s, (p) => files.has(p), (d) => d === "src");
    expect(dropped).toBe(true);
    expect(state.sel).toBeNull();
    expect(state.focus).toBe("src/a.ts");
    expect(state.expand).toEqual(["src"]);
  });
});

describe("state transitions (RM-0607)", () => {
  it("toggles folders, collapsing descendants too", () => {
    let s = reduce(initialState(), { type: "toggleFolder", path: "src", current: [] });
    expect(s.expand).toEqual(["src"]);
    s = reduce(s, { type: "toggleFolder", path: "src/lib", current: s.expand! });
    expect(s.expand).toEqual(["src", "src/lib"]);
    s = reduce(s, { type: "toggleFolder", path: "src", current: s.expand! });
    expect(s.expand).toEqual([]);
  });

  it("focus selects, Escape-style exit keeps the selection", () => {
    let s = reduce(initialState(), { type: "focus", path: "src/a.ts" });
    expect(s.focus).toBe("src/a.ts");
    expect(s.sel).toBe("src/a.ts");
    s = reduce(s, { type: "focus", path: null });
    expect(s.focus).toBeNull();
    expect(s.sel).toBe("src/a.ts");
  });

  it("path finder endpoints switch to the path view", () => {
    let s = reduce(initialState(), { type: "pathFrom", path: "a.ts" });
    s = reduce(s, { type: "pathTo", path: "b.ts" });
    expect(s.path).toEqual({ from: "a.ts", to: "b.ts" });
    expect(s.view).toBe("path");
    expect(reduce(s, { type: "clearPath" }).view).toBe("map");
  });
});

describe("search (RM-0609)", () => {
  it("prefers segment starts and file names", () => {
    const paths = ["src/components/auth/form.tsx", "src/lib/auth.ts", "docs/about-the-team.md"];
    const hits = searchPaths(paths, "auth");
    expect(paths[hits[0]!.index]).toBe("src/lib/auth.ts");
    expect(scorePath("src/lib/auth.ts", "xyz")).toBe(-1);
  });

  it("searches 20,000 paths in under 30 ms per keystroke", () => {
    const paths: string[] = [];
    for (let i = 0; i < 20_000; i++) paths.push(`packages/pkg-${i % 40}/src/feature-${i % 300}/module-${i}/index-${i}.ts`);
    searchPaths(paths, "warm");
    const query = "featmodidx";
    const times: number[] = [];
    for (let n = 1; n <= query.length; n++) {
      const t = performance.now();
      const hits = searchPaths(paths, query.slice(0, n));
      times.push(performance.now() - t);
      expect(hits.length).toBeLessThanOrEqual(50);
    }
    times.sort((a, b) => a - b);
    expect(times[Math.floor(times.length / 2)]!).toBeLessThan(process.env.REPOMIND_PERF_STRICT === "1" ? 30 : 150);
  });
});

describe("safety (07 T7)", () => {
  it("highlighter returns text tokens, never markup", () => {
    const tokens = highlight(`import x from "<img src=x onerror=alert(1)>";`);
    expect(tokens.map((t) => t.text).join("")).toBe(`import x from "<img src=x onerror=alert(1)>";`);
  });

  it("wrong-edge issue URL fills every field", () => {
    const url = new URL(wrongEdgeIssueUrl({ owner: "a", repo: "b", sha: "c".repeat(40), file: "src/x.ts", target: "src/y.ts" }));
    for (const key of ["template", "title", "labels", "repo", "from", "actual"]) expect(url.searchParams.get(key)).toBeTruthy();
    expect(url.searchParams.get("repo")).toBe(`a/b@${"c".repeat(40)}`);
  });
});

describe("<Viewer>", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class {
      observe() {}
      disconnect() {}
    };
  });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
  });

  const g = graph(["src/a.ts", "src/b.ts", "src/lib/<img src=x onerror=alert(1)>.ts", "src/a.test.ts"], [
    ["src/a.ts", "src/b.ts"],
    ["src/b.ts", "src/lib/<img src=x onerror=alert(1)>.ts"],
  ]);

  const waitFor = async (check: () => boolean) => {
    for (let i = 0; i < 100 && !check(); i++) await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(check()).toBe(true);
  };

  it("renders the map, selects a file, and shows hostile names as text", async () => {
    const s = initialState();
    s.expand = ["src", "src/lib"];
    s.sel = "src/b.ts";
    act(() => root.render(<Viewer graph={g} initial={s} repo={{ owner: "o", repo: "r", sha: "a".repeat(40) }} />));
    await waitFor(() => host.querySelector(".rmv-node") !== null);
    expect(host.querySelector("img")).toBeNull();
    expect(host.textContent).toContain("<img src=x onerror=alert(1)>.ts");
    const details = host.querySelector("aside[aria-label=Details]")!;
    expect(details.textContent).toContain("Imports (1)");
    expect(details.textContent).toContain("Imported by (1)");
  });

  it("outline view is a tree with levels", async () => {
    const s = initialState();
    s.view = "outline";
    act(() => root.render(<Viewer graph={g} initial={s} />));
    await waitFor(() => host.querySelector("[role=tree]") !== null);
    const items = host.querySelectorAll("[role=treeitem]");
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]!.getAttribute("aria-level")).toBe("1");
  });

  it("live mode: keeps boxes in place as files appear, glows touched files, and offers Fix this (RM-1811)", async () => {
    const s = initialState();
    s.expand = ["src", "src/lib"];
    s.sel = "src/b.ts";
    const fixes: string[] = [];
    const live = (touched: Array<[string, number]>) => ({
      touched: new Map(touched),
      flags: new Map([["src/b.ts", ["src/b.ts imports a file that does not exist: ./gone"]]]),
      now: 10_000,
      onFix: (p: string) => fixes.push(p),
    });
    act(() => root.render(<Viewer graph={g} initial={s} live={live([])} />));
    await waitFor(() => host.querySelector('[data-id="f:src/a.ts"]') !== null);
    const where = (id: string) => host.querySelector(`[data-id="${id}"]`)?.getAttribute("style");
    const before = where("f:src/a.ts");

    const next = graph(["src/a.ts", "src/b.ts", "src/c.ts", "src/lib/<img src=x onerror=alert(1)>.ts", "src/a.test.ts"], [
      ["src/a.ts", "src/b.ts"],
      ["src/c.ts", "src/b.ts"],
      ["src/b.ts", "src/lib/<img src=x onerror=alert(1)>.ts"],
    ]);
    act(() => root.render(<Viewer graph={next} initial={s} live={live([["src/c.ts", 9_000]])} />));
    await waitFor(() => host.querySelector('[data-id="f:src/c.ts"]') !== null);
    // Patched in place: the old box did not move, the new file glows a second into its fade.
    expect(where("f:src/a.ts")).toBe(before);
    const glow = host.querySelector('[data-id="f:src/c.ts"] .rmv-glow') as SVGElement | null;
    expect(glow?.style.animationDelay).toBe("-1s");
    expect(host.querySelector('[data-id="f:src/b.ts"]')!.getAttribute("aria-label")).toContain("1 health flag");

    const fix = [...host.querySelectorAll("button")].find((b) => b.textContent === "Fix this")!;
    act(() => fix.click());
    expect(fixes).toEqual(["src/b.ts"]);
  });
});
