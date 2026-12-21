import { describe, expect, it } from "vitest";
import { emptyGraphDiff, type HealthFlag } from "@repomind/core/graph";
import { flagsByPath, GLOW_MS, takeToken, touch, touchedPaths, editorUrl } from "./live";
import { toLayoutDiff } from "@repomind/layout";

const file = (path: string) => ({ path, lang: "ts", kind: "source", loc: 1, bytes: 1, flags: 0 }) as never;

describe("live map helpers (RM-1811)", () => {
  const diff = emptyGraphDiff();
  diff.files.added.push(file("src/new.ts"));
  diff.files.removed.push(file("src/old.ts"));
  diff.edges.added.push({ from: "src/a.ts", to: "src/new.ts", flags: 1 });
  diff.edges.changed.push({ from: "src/b.ts", to: "src/a.ts", before: 1, after: 3 });

  it("lists every touched file once", () => {
    expect(touchedPaths(diff)).toEqual(["src/a.ts", "src/b.ts", "src/new.ts", "src/old.ts"]);
  });

  it("refreshes touches and forgets finished glows", () => {
    const a = touch(new Map(), ["x", "y"], 1000);
    const b = touch(a, ["y"], 1000 + GLOW_MS);
    expect([...b]).toEqual([["y", 1000 + GLOW_MS]]);
  });

  it("converts a graph diff for compare mode", () => {
    expect(toLayoutDiff(diff)).toEqual({
      files: { added: ["src/new.ts"], removed: ["src/old.ts"] },
      edges: { added: [["src/a.ts", "src/new.ts", 1]], removed: [] },
      changedFiles: ["src/b.ts"],
    });
  });

  it("indexes flags by each file they involve", () => {
    const f = (id: string, files: string[]) => ({ id, kind: "cycle-introduced", severity: "error", files, message: id, fix: id }) as HealthFlag;
    const m = flagsByPath([f("c1", ["a", "b"]), f("c1", ["a", "b"]), f("u1", ["a"])]);
    expect(m.get("a")!.map((x) => x.id)).toEqual(["c1", "u1"]);
    expect(m.get("b")!.map((x) => x.id)).toEqual(["c1"]);
  });

  it("takes the token out of the URL and keeps it for the tab", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(takeToken("http://127.0.0.1:4400/?token=abc&x=1", storage)).toEqual({ token: "abc", clean: "http://127.0.0.1:4400/?x=1" });
    expect(takeToken("http://127.0.0.1:4400/", storage)).toEqual({ token: "abc", clean: null });
  });
});

describe("editorUrl", () => {
  it("builds links for Unix and Windows paths, encoding what a URL can't hold", () => {
    expect(editorUrl("vscode", "/home/me/my app", "src/[id]/a#b.ts")).toBe("vscode://file/home/me/my%20app/src/%5Bid%5D/a%23b.ts");
    expect(editorUrl("cursor", "C:\\work\\app\\", "src/a.ts")).toBe("cursor://file/C:/work/app/src/a.ts");
  });
});
