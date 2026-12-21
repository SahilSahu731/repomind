import { describe, expect, it } from "vitest";
import { emptyGraphDiff, type HealthFlag } from "@repomind/core/graph";
import { compareCounts, compareHref, compareReport, gitHubCompareUrl, isRefLike, parseCompareSpec, readerFix } from "./index";

describe("compare URLs (RM-1204)", () => {
  it("parses GitHub's shapes", () => {
    expect(parseCompareSpec("v1.0...v2.0")).toEqual({ base: "v1.0", head: "v2.0", threeDot: true });
    expect(parseCompareSpec("main..feature/login")).toEqual({ base: "main", head: "feature/login", threeDot: false });
    expect(parseCompareSpec("release/2024.1...a1b2c3d")).toEqual({ base: "release/2024.1", head: "a1b2c3d", threeDot: true });
    expect(parseCompareSpec("feature")).toEqual({ base: null, head: "feature", threeDot: true });
  });

  it("refuses what git and URLs don't allow", () => {
    for (const bad of ["", "...", "a...", "...b", "a....b", "a b...c", "../etc", "a...b/../c", "-x...main", "a...b.lock", "a\u0000...b", "x".repeat(251)]) expect(parseCompareSpec(bad), bad).toBeNull();
    expect(isRefLike("feature/x")).toBe(true);
    expect(isRefLike("feature/.x")).toBe(false);
  });

  it("builds both addresses, keeping slashes in refs", () => {
    expect(compareHref("acme", "web", "v1", "feature/a b")).toBe("/acme/web/compare/v1...feature/a%20b");
    expect(compareHref("acme", "web", null, "dev")).toBe("/acme/web/compare/dev");
    expect(gitHubCompareUrl("acme", "web", { base: "main", head: "dev", threeDot: false })).toBe("https://github.com/acme/web/compare/main..dev");
  });
});

describe("compare report (RM-1204)", () => {
  const file = (path: string, loc = 10) => ({ path, lang: "ts", kind: "source", loc, bytes: 1, flags: 0 }) as never;
  const diff = emptyGraphDiff();
  diff.files.added.push(file("src/new.ts", 40));
  diff.files.removed.push(file("src/old.ts"));
  diff.files.changed.push({ path: "src/a.ts", before: file("src/a.ts", 10), after: file("src/a.ts", 7), changed: ["loc", "bytes"] }, { path: "src/b.ts", before: file("src/b.ts"), after: file("src/b.ts"), changed: ["bytes"] });
  diff.edges.added.push({ from: "src/a.ts", to: "src/new.ts", flags: 2 });
  diff.packages.added.push({ name: "zod", kind: "npm" } as never);
  const flag: HealthFlag = {
    id: "x",
    kind: "cycle-introduced",
    severity: "error",
    files: ["src/a.ts", "src/new.ts"],
    message: "New import cycle between src/a.ts and src/new.ts.",
    fix: "Break the cycle: move the shared code into a new module. Then call repomind_session_report to confirm no cycle remains.",
  };

  it("lists problems first, skips byte-only edits, and points each item at a file", () => {
    const report = compareReport(diff, [flag]);
    expect(report.map((s) => s.id)).toEqual(["problems", "files", "imports", "packages"]);
    expect(report[0]!.items[0]).toMatchObject({ text: "New import cycle", tone: "error", path: "src/a.ts" });
    expect(report[0]!.items[0]!.detail).not.toContain("repomind_");
    expect(report[1]!.items.map((i) => [i.text, i.detail])).toEqual([
      ["src/new.ts", "Added · 40 lines"],
      ["src/old.ts", "Removed"],
      ["src/a.ts", "-3 lines"],
    ]);
    expect(report[3]!.items[0]).toMatchObject({ text: "zod", path: null });
    expect(compareCounts(diff, [flag])).toMatchObject({ filesAdded: 1, filesRemoved: 1, filesChanged: 2, importsAdded: 1, packagesAdded: 1, problems: 1 });
  });

  it("drops only the sentences meant for agent tools", () => {
    expect(readerFix("Do this. Then call repomind_check_change. And that.")).toBe("Do this. And that.");
  });
});
