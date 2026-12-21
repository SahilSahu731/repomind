import { appendFileSync, mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { watchFolder, type Watcher } from "../src/watcher";
import { makeRepo, until, write } from "./helpers";

const cleanups: Array<() => unknown> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function setup() {
  const { root, cleanup } = makeRepo();
  cleanups.push(cleanup);
  const batches: string[][] = [];
  const errors: Error[] = [];
  const w: Watcher = await watchFolder(root, {
    debounceMs: 100,
    onBatch: (b) => batches.push(b),
    onError: (e) => errors.push(e),
  });
  cleanups.push(() => w.close());
  const all = () => new Set(batches.flat());
  return { root, batches, errors, all };
}

describe("watchFolder", () => {
  it("reports edits, adds, deletes and folder renames as repo-relative paths", async () => {
    const { root, all, errors } = await setup();
    appendFileSync(path.join(root, "src/a.ts"), "// edit\n");
    write(root, "src/new/deep/c.ts", "export const c = 1;\n");
    rmSync(path.join(root, "src/index.ts"));
    renameSync(path.join(root, "src/lib"), path.join(root, "src/library"));
    await until(() => {
      const seen = all();
      return (
        ["src/a.ts", "src/index.ts", "src/lib", "src/library"].every((p) => seen.has(p)) &&
        [...seen].some((p) => p === "src/new" || p.startsWith("src/new/"))
      );
    });
    expect(errors).toEqual([]);
  });

  it("debounces a burst into one batch", async () => {
    const { root, batches } = await setup();
    for (let i = 0; i < 30; i++) write(root, `src/burst/f${i}.ts`, `export const v = ${i};\n`);
    await until(() => batches.length > 0);
    await new Promise((r) => setTimeout(r, 300));
    expect(batches).toHaveLength(1);
    expect(batches[0]).toEqual([...batches[0]!].sort());
  });

  it("ignores dependency folders and its own state folder", async () => {
    const { root, all } = await setup();
    mkdirSync(path.join(root, "node_modules/x"), { recursive: true });
    write(root, "node_modules/x/index.js", "module.exports = 1;\n");
    write(root, ".repomind/live.db", "x");
    write(root, ".git/HEAD", "ref: refs/heads/main\n");
    write(root, "src/marker.ts", "export const m = 1;\n");
    await until(() => all().has("src/marker.ts"));
    expect([...all()].filter((p) => /node_modules|\.repomind|\.git/.test(p))).toEqual([]);
  });
});
