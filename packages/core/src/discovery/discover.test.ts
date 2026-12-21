import { mkdirSync, symlinkSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { budget, makeTree } from "../../test/helpers";
import { discoverFiles } from "./discover";

let cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.forEach((c) => c());
  cleanups = [];
});
const tree = (files: Record<string, string | Buffer>) => {
  const t = makeTree(files);
  cleanups.push(t.cleanup);
  return t.root;
};
const paths = async (root: string, extra: Partial<Parameters<typeof discoverFiles>[0]> = {}) =>
  (await discoverFiles({ root, maxFiles: 1000, ...extra })).files.map((f) => f.path);

describe("discoverFiles (05 §3.2)", () => {
  it("skips always-ignored folders", async () => {
    const root = tree({
      "src/a.ts": "",
      "node_modules/x/index.js": "",
      "dist/a.js": "",
      ".next/x.js": "",
      "coverage/x.js": "",
      "packages/p/build/x.js": "",
      ".git/HEAD": "",
    });
    expect(await paths(root)).toEqual(["src/a.ts"]);
  });

  it("respects nested .gitignore files and negation patterns", async () => {
    const root = tree({
      ".gitignore": "*.log\ngenerated/\n!keep.log\n",
      "a.log": "",
      "keep.log": "",
      "src/generated/x.ts": "",
      "src/.gitignore": "secret.ts\n",
      "src/secret.ts": "",
      "src/ok.ts": "",
      "other/secret.ts": "",
      "pkg/.gitignore": "!important.log\n",
      "pkg/important.log": "",
    });
    expect(await paths(root)).toEqual([
      ".gitignore",
      "keep.log",
      "other/secret.ts",
      "pkg/.gitignore",
      "pkg/important.log",
      "src/.gitignore",
      "src/ok.ts",
    ]);
  });

  it("can skip .gitignore for tarballs, which only contain tracked files", async () => {
    const root = tree({ ".gitignore": "**/package.json\n", "package.json": "{}", "a.ts": "" });
    expect(await paths(root, { respectGitignore: false })).toEqual([".gitignore", "a.ts", "package.json"]);
    expect(await paths(root)).toEqual([".gitignore", "a.ts"]);
  });

  it("applies analysis.exclude globs", async () => {
    const root = tree({ "src/a.ts": "", "src/fixtures/b.ts": "", "scripts/c.ts": "" });
    expect(await paths(root, { exclude: ["**/fixtures/**", "scripts/**"] })).toEqual(["src/a.ts"]);
  });

  it("never follows symlinks, so loops terminate", async () => {
    const root = tree({ "src/a.ts": "" });
    mkdirSync(path.join(root, "loop"));
    symlinkSync(root, path.join(root, "loop", "back"), "dir");
    symlinkSync(path.join(root, "src/a.ts"), path.join(root, "src/link.ts"));
    expect(await paths(root)).toEqual(["src/a.ts"]);
  });

  it("reads .gitattributes: generated files are kept and marked, vendored files are skipped", async () => {
    const root = tree({
      ".gitattributes":
        "gen/** linguist-generated\nthird_party/** linguist-vendored\n*.pb.ts linguist-generated=true\n",
      "gen/a.ts": "",
      "third_party/b.ts": "",
      "src/c.pb.ts": "",
      "src/d.ts": "",
    });
    const result = await discoverFiles({ root, maxFiles: 1000 });
    expect(result.files.map((f) => [f.path, f.generated])).toEqual([
      [".gitattributes", false],
      ["gen/a.ts", true],
      ["src/c.pb.ts", true],
      ["src/d.ts", false],
    ]);
    expect(result.skipped).toEqual([{ path: "third_party/b.ts", code: "VENDORED" }]);
  });

  it("marks binary extensions and stops at maxFiles", async () => {
    const root = tree({ "a.png": Buffer.from([0x89, 0x50]), "b.ts": "", "c.ts": "", "d.ts": "" });
    const all = await discoverFiles({ root, maxFiles: 1000 });
    expect(all.files.find((f) => f.path === "a.png")?.binary).toBe(true);
    const capped = await discoverFiles({ root, maxFiles: 2 });
    expect(capped.files).toHaveLength(2);
    expect(capped.truncated).toBe(true);
  });

  it("discovers a 50,000-file tree in under 2 seconds", async () => {
    const files: Record<string, string> = {};
    for (let d = 0; d < 500; d++) for (let f = 0; f < 100; f++) files[`src/d${d}/f${f}.ts`] = "";
    const root = tree(files);
    const start = performance.now();
    const result = await discoverFiles({ root, maxFiles: 500_000 });
    expect(result.files).toHaveLength(50_000);
    expect(performance.now() - start).toBeLessThan(budget(2000));
  }, 60_000);
});
