import { renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { analyze, type AnalyzeOptions } from "../src/analyze";
import { createParseCache, type ParseCache } from "../src/extract/cache";
import { serializeGraph } from "../src/graph/serialize";
import { FIXED_NOW, makeTree } from "./helpers";

const trees: Array<() => void> = [];
afterEach(() => {
  while (trees.length) trees.pop()!();
});

function tree(files: Record<string, string | object>): string {
  const { root, cleanup } = makeTree(files);
  trees.push(cleanup);
  return root;
}

const run = (root: string, extra: Partial<AnalyzeOptions> = {}) => analyze({ root, concurrency: 1, now: FIXED_NOW, ...extra });

/** Analyzes with the cache and without it; the graphs must be byte-identical. */
async function same(root: string, cache: ParseCache, extra: Partial<AnalyzeOptions> = {}) {
  const cached = await run(root, { cache, ...extra });
  const fresh = await run(root, extra);
  expect(serializeGraph(cached.graph)).toBe(serializeGraph(fresh.graph));
  return cached.parse;
}

const APP = {
  "package.json": { name: "app", main: "src/index.ts" },
  "src/index.ts": 'import { a } from "./a";\nimport { b } from "./b";\nexport const main = () => a() + b();\n',
  "src/a.ts": 'import { util } from "./util";\nexport const a = () => util(1);\n',
  "src/b.ts": 'import { util } from "./util";\nimport { z } from "zod";\nexport const b = () => util(2) + String(z);\n',
  "src/util.ts": "export const util = (n: number) => n * 2;\n",
};

describe("parse cache (RM-1801)", () => {
  it("parses everything once, then nothing when no file changed", async () => {
    const root = tree(APP);
    const cache = createParseCache();
    expect(await same(root, cache)).toEqual({ parsed: 4, reused: 0 });
    expect(await same(root, cache)).toEqual({ parsed: 0, reused: 4 });
    expect(cache.size).toBe(4);
  });

  it("re-parses only the edited file, and the graph follows the edit", async () => {
    const root = tree(APP);
    const cache = createParseCache();
    await same(root, cache);
    writeFileSync(path.join(root, "src/a.ts"), 'import { b } from "./b";\nexport const a = () => b();\n');
    expect(await same(root, cache)).toEqual({ parsed: 1, reused: 3 });
  });

  it("notices an edit that keeps the file's size", async () => {
    const root = tree(APP);
    const cache = createParseCache();
    await same(root, cache);
    const original = APP["src/util.ts"];
    // Same byte length as the original, so only the timestamps tell the edit apart.
    const edited = 'import "./a";\nexport const util = 1;     \n';
    expect(edited.length).toBe(original.length);
    writeFileSync(path.join(root, "src/util.ts"), edited);
    expect(await same(root, cache)).toEqual({ parsed: 1, reused: 3 });
  });

  it("handles added, deleted and renamed files", async () => {
    const root = tree(APP);
    const cache = createParseCache();
    await same(root, cache);

    writeFileSync(path.join(root, "src/c.ts"), 'import { a } from "./a";\nexport const c = a;\n');
    expect(await same(root, cache)).toEqual({ parsed: 1, reused: 4 });

    rmSync(path.join(root, "src/b.ts"));
    expect(await same(root, cache)).toEqual({ parsed: 0, reused: 4 });
    expect(cache.size).toBe(4);

    renameSync(path.join(root, "src/util.ts"), path.join(root, "src/helpers.ts"));
    const after = await same(root, cache);
    // The renamed file is a new path; the cache keeps no entry for the old one.
    expect(after.parsed).toBe(1);
    expect(cache.size).toBe(4);
  });

  it("re-parses files the caller invalidates, whatever their stamps say", async () => {
    const root = tree(APP);
    const cache = createParseCache();
    await same(root, cache);
    cache.invalidate(["src/a.ts", "src/b.ts", "not/a/file.ts"]);
    expect(await same(root, cache)).toEqual({ parsed: 2, reused: 2 });
    expect(await same(root, cache)).toEqual({ parsed: 0, reused: 4 });
  });

  it("starts over when the parse limits change", async () => {
    const root = tree(APP);
    const cache = createParseCache();
    await same(root, cache);
    expect(await same(root, cache, { limits: { maxImportsPerFile: 1 } })).toEqual({ parsed: 4, reused: 0 });
  });

  it("stays identical to a fresh analysis through a sequence of edits", async () => {
    const files: Record<string, string | object> = { "package.json": { name: "seq", main: "src/f0.ts" } };
    for (let i = 0; i < 12; i++) files[`src/f${i}.ts`] = `import "./f${(i + 1) % 12}";\nexport const v${i} = ${i};\n`;
    const root = tree(files);
    const cache = createParseCache();
    await same(root, cache);
    // A fixed edit script: rewire imports, add a cycle-breaking file, delete one, edit again.
    const steps: Array<() => void> = [
      () => writeFileSync(path.join(root, "src/f3.ts"), 'import "./f7";\nimport "zod";\n'),
      () => writeFileSync(path.join(root, "src/new.ts"), 'import "./f0";\nimport "./missing";\n'),
      () => rmSync(path.join(root, "src/f5.ts")),
      () => writeFileSync(path.join(root, "src/f4.ts"), "export {};\n"),
      () => writeFileSync(path.join(root, "src/f5.ts"), 'import "./new";\n'),
    ];
    for (const step of steps) {
      step();
      await same(root, cache);
    }
  });
});
