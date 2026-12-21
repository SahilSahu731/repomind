import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyze } from "../src/analyze";
import type { RepoGraph } from "../src/graph/types";
import { fixPrompt, formatHealthFlags, godFileThresholds, healthFlags, type HealthFlag } from "../src/query/health";
import { repoAreas } from "../src/query/overview";
import { analyzeTree, FIXED_NOW, FIXTURES } from "./helpers";

type Tree = Record<string, string | object>;

/** app → ui → lib, plus 36 small lib helpers so size statistics mean something. */
const BASE: Tree = {
  "package.json": { name: "layers", main: "src/app/main.ts" },
  "src/app/main.ts": 'import { button } from "../ui/button";\nexport const main = button;\n',
  "src/ui/button.ts": 'import { fmt } from "../lib/fmt";\nexport const button = fmt;\n',
  "src/lib/fmt.ts": 'import { h0 } from "./h/h0";\nexport const fmt = h0;\n',
};
for (let i = 0; i < 36; i++) {
  BASE[`src/lib/h/h${i}.ts`] = `${i < 35 ? `import "./h${i + 1}";\n` : ""}export const h${i} = ${i};\n`;
}

async function flagsFor(change: Tree, remove: string[] = []) {
  const after = { ...BASE, ...change };
  for (const r of remove) delete after[r];
  const [a, b] = await Promise.all([analyzeTree(BASE), analyzeTree(after)]);
  return healthFlags(a, b);
}

const kinds = (flags: Array<{ kind: string }>) => flags.map((f) => f.kind);

describe("healthFlags (RM-1804)", () => {
  it("flags nothing when nothing structural changed", async () => {
    expect(await flagsFor({})).toEqual([]);
    expect(
      await flagsFor({ "src/lib/fmt.ts": 'import { h0 } from "./h/h0";\nexport const fmt = h0; // tweak\n' }),
    ).toEqual([]);
    // A properly wired new file: no flags.
    expect(
      await flagsFor({
        "src/ui/icon.ts": 'import { fmt } from "../lib/fmt";\nexport const icon = fmt;\n',
        "src/app/main.ts":
          'import { button } from "../ui/button";\nimport { icon } from "../ui/icon";\nexport const main = [button, icon];\n',
      }),
    ).toEqual([]);
  });

  it("flags a new cycle, with a fix instruction", async () => {
    const flags = await flagsFor({ "src/lib/h/h35.ts": 'import "./h0";\nexport const h35 = 35;\n' });
    expect(kinds(flags)).toEqual(["cycle-introduced"]);
    expect(flags[0]).toMatchObject({
      severity: "error",
      id: expect.stringMatching(/^cycle-introduced:[0-9a-f]{8}$/),
    });
    expect(flags[0]!.files).toHaveLength(36);
    expect(flags[0]!.fix).toMatch(/^Break the import cycle between src\/lib\/h\/h0\.ts/);
  });

  it("flags a cycle that grew", async () => {
    const base = { ...BASE, "src/lib/h/h1.ts": 'import "./h0";\nimport "./h2";\nexport const h1 = 1;\n' };
    const after = { ...base, "src/lib/h/h3.ts": 'import "./h1";\nimport "./h4";\nexport const h3 = 3;\n' };
    const [a, b] = await Promise.all([analyzeTree(base), analyzeTree(after)]);
    const flags = healthFlags(a, b);
    expect(kinds(flags)).toEqual(["cycle-grown"]);
    expect(flags[0]!.message).toMatch(/grew from 2 to 4 files/);
  });

  it("flags broken imports", async () => {
    const flags = await flagsFor({
      "src/ui/button.ts":
        'import { fmt } from "../lib/fmt";\nimport "../lib/nope";\nexport const button = fmt;\n',
    });
    expect(flags).toEqual([
      expect.objectContaining({ kind: "broken-import", files: ["src/ui/button.ts"], severity: "error", line: 2 }),
    ]);
  });

  it("flags an import pointing up the inferred layers, but not type-only ones", async () => {
    const up = await flagsFor({
      "src/lib/fmt.ts":
        'import { h0 } from "./h/h0";\nimport { button } from "../ui/button";\nexport const fmt = [h0, button];\n',
    });
    // lib → ui also closes a cycle, which is flagged first.
    expect(kinds(up)).toEqual(["cycle-introduced", "layer-violation"]);
    const layer = up.find((f) => f.kind === "layer-violation")!;
    expect(layer.message).toBe(
      "src/lib/fmt.ts (src/lib, layer 1) now imports src/ui/button.ts (src/ui, layer 2): a lower layer depending on a higher one.",
    );
    expect(layer.fix).toMatch(/must not import src\/ui\/button.ts/);
    expect(layer.line).toBe(2);

    // Upward without a cycle: a new lib file imports app.
    const noCycle = await flagsFor({
      "src/lib/cfg.ts": 'import { main } from "../app/main";\nexport const cfg = main;\n',
      "src/lib/fmt.ts": 'import { h0 } from "./h/h0";\nimport "./cfg";\nexport const fmt = h0;\n',
    });
    expect(kinds(noCycle)).toContain("layer-violation");

    const typeOnly = await flagsFor({
      "src/lib/fmt.ts":
        'import { h0 } from "./h/h0";\nimport type { button } from "../ui/button";\nexport const fmt = h0;\n',
    });
    expect(kinds(typeOnly)).not.toContain("layer-violation");
  });

  it("does not treat sibling areas as layered", async () => {
    // src/data only imports lib, so it sits on ui's level or above it by inference, but nothing in
    // ui depended on data before: ui → data is a new dependency between siblings, not an inversion.
    const withData = {
      ...BASE,
      // ui sits above data by inferred level (lib/h ← lib ← ui; lib/h ← data), yet they're siblings.
      "src/theme/colors.ts": 'import { h2 } from "../lib/h/h2";\nexport const colors = h2;\n',
      "src/ui/button.ts":
        'import { fmt } from "../lib/fmt";\nimport { colors } from "../theme/colors";\nexport const button = [fmt, colors];\n',
      "src/data/store.ts": 'import { h3 } from "../lib/h/h3";\nimport "./db";\nexport const store = h3;\n',
      "src/data/db.ts": 'import { h1 } from "../lib/h/h1";\nexport const db = h1;\n',
      "src/app/main.ts":
        'import { button } from "../ui/button";\nimport { store } from "../data/store";\nexport const main = [button, store];\n',
    };
    const [a, b] = await Promise.all([
      analyzeTree(withData),
      analyzeTree({
        ...withData,
        "src/data/store.ts":
          'import { h3 } from "../lib/h/h3";\nimport "./db";\nimport { button } from "../ui/button";\nexport const store = [h3, button];\n',
      }),
    ]);
    const areas = repoAreas(a);
    const level = (dir: string) => areas.layers.findIndex((l) => l.includes(dir));
    expect(level("src/data")).toBeLessThan(level("src/ui"));
    expect(kinds(healthFlags(a, b))).not.toContain("layer-violation");
  });

  it("uses explicit layers when given", async () => {
    const [a, b] = await Promise.all([
      analyzeTree(BASE),
      analyzeTree({
        ...BASE,
        "src/ui/button.ts": 'import { main } from "../app/main";\nexport const button = 1;\n',
      }),
    ]);
    // Declared order says app is the bottom: ui → app is then allowed, app → ui is upward.
    const flags = healthFlags(a, b, { layers: [["src/app"], ["src/ui"], ["src/lib"]] });
    expect(kinds(flags).filter((k) => k === "layer-violation")).toEqual([]);
    const inferred = healthFlags(a, b);
    expect(kinds(inferred)).toContain("layer-violation");
  });

  it("flags a file growing far beyond the repo's own sizes", async () => {
    const big = Array.from({ length: 900 }, (_, i) => `export const v${i} = ${i};`).join("\n");
    const flags = await flagsFor({
      "src/lib/fmt.ts": `import { h0 } from "./h/h0";\nexport const fmt = h0;\n${big}\n`,
    });
    expect(flags).toEqual([expect.objectContaining({ kind: "god-file", files: ["src/lib/fmt.ts"] })]);
    expect(flags[0]!.message).toMatch(/902 lines \(this repo's threshold: \d+\)/);
    // Already big at the baseline: not flagged again.
    const base = {
      ...BASE,
      "src/lib/fmt.ts": `import { h0 } from "./h/h0";\nexport const fmt = h0;\n${big}\n`,
    };
    const [a, b] = await Promise.all([
      analyzeTree(base),
      analyzeTree({ ...base, "src/lib/x.ts": 'import "./fmt";\n' }),
    ]);
    expect(kinds(healthFlags(a, b))).not.toContain("god-file");
  });

  it("counts only runtime importers toward a god file", async () => {
    const importers = (spec: string) =>
      Object.fromEntries(
        Array.from({ length: 20 }, (_, i) => [`src/app/u${i}.ts`, `${spec} from "../lib/h/h7";\nexport const u${i} = 1;\n`]),
      );
    const typeOnly = await flagsFor(importers("import type { h7 }"));
    expect(kinds(typeOnly)).not.toContain("god-file");
    const value = await flagsFor(importers("import { h7 }"));
    expect(value.find((f) => f.kind === "god-file")?.message).toMatch(/21 runtime importers/);
    // The package's main file is meant to be imported widely.
    const main = await flagsFor({
      ...importers("import { h7 }"),
      "package.json": { name: "layers", main: "src/lib/h/h7.ts" },
    });
    expect(kinds(main)).not.toContain("god-file");
  });

  it("derives god-file thresholds from the repo, and needs enough files", async () => {
    const g = await analyzeTree(BASE);
    expect(godFileThresholds(g)).toEqual({ loc: 400, fanIn: 15 });
    expect(godFileThresholds(await analyzeTree({ "a.ts": "export const a = 1;\n" }))).toBeNull();
  });

  it("flags new orphans, and files that lost their last importer", async () => {
    const added = await flagsFor({ "src/lib/stray.ts": "export const stray = 1;\n" });
    expect(added).toEqual([
      expect.objectContaining({
        kind: "orphan",
        severity: "info",
        message: "src/lib/stray.ts is new and nothing imports it.",
      }),
    ]);
    const lost = await flagsFor({ "src/app/main.ts": "export const main = 1;\n" });
    expect(lost.map((f) => f.message)).toContain("Nothing imports src/ui/button.ts any more.");
    // Tests, configs and entry points are never orphans.
    expect(
      await flagsFor({
        "src/lib/fmt.test.ts": 'import "./fmt";\n',
        "vite.config.ts": "export default {};\n",
      }),
    ).toEqual([]);
    // Nor are files run on their own by convention.
    expect(
      await flagsFor({
        "scripts/seed.ts": "export {};\n",
        "bench/parse.ts": "export {};\n",
        "src/lib/h/hash.worker.ts": "export {};\n",
        "src/mdx-components.tsx": "export const c = 1;\n",
      }),
    ).toEqual([]);
  });

  it("formats flags worst first, with fixes, and counts the rest", () => {
    const flag = (n: number) => ({
      id: `orphan:${n}`,
      kind: "orphan" as const,
      severity: "info" as const,
      files: [`f${n}.ts`],
      message: `m${n}`,
      fix: `fix ${n}`,
    });
    expect(formatHealthFlags([])).toBe("No health flags.");
    expect(formatHealthFlags([flag(1), flag(2), flag(3)], { max: 2, indent: "  " })).toBe(
      "  [info] m1\n    Fix: fix 1\n  [info] m2\n    Fix: fix 2\n  … and 1 more",
    );
    expect(formatHealthFlags([flag(1)], { fixes: false })).toBe("[info] m1");
  });

  it("gives stable ids", async () => {
    const change = {
      "src/lib/h/h35.ts": 'import "./h0";\nexport const h35 = 35;\n',
      "src/lib/stray.ts": "export const s = 1;\n",
    };
    const [x, y] = await Promise.all([flagsFor(change), flagsFor(change)]);
    expect(x.map((f) => f.id)).toEqual(y.map((f) => f.id));
    expect(new Set(x.map((f) => f.id)).size).toBe(x.length);
  });
});

describe("no false positives on the fixtures", () => {
  const names = readdirSync(FIXTURES)
    .filter((n) => !n.startsWith("."))
    .sort();

  async function analyzeCopy(name: string, edit: (root: string) => void): Promise<[RepoGraph, RepoGraph]> {
    const root = mkdtempSync(path.join(tmpdir(), "repomind-health-"));
    try {
      cpSync(path.join(FIXTURES, name), root, { recursive: true });
      const before = (await analyze({ root, concurrency: 1, now: FIXED_NOW })).graph;
      edit(root);
      const after = (await analyze({ root, concurrency: 1, now: FIXED_NOW })).graph;
      return [before, after];
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }

  it.each(names)("%s: no flags for itself, or after editing every source file", async (name) => {
    const [before, after] = await analyzeCopy(name, (root) => {
      const walk = (dir: string): void => {
        for (const entry of readdirSync(dir)) {
          const p = path.join(dir, entry);
          if (statSync(p).isDirectory()) walk(p);
          else if (/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(entry))
            writeFileSync(p, `${readFileSync(p, "utf8")}\n// edited by an agent\n`);
        }
      };
      walk(root);
    });
    expect(healthFlags(before, before)).toEqual([]);
    expect(healthFlags(before, after)).toEqual([]);
  });
});

describe("fixPrompt (RM-1809)", () => {
  const flag = (i: number, severity: HealthFlag["severity"] = "error"): HealthFlag => ({
    id: `f${i}`,
    kind: "cycle-introduced",
    severity,
    files: [`src/f${i}.ts`],
    message: `problem ${i}`,
    fix: `do ${i}`,
  });

  it("is empty with nothing to fix", () => {
    expect(fixPrompt([])).toBe("");
  });

  it("lists each problem with its place and fix, under a header for the moment", () => {
    const text = fixPrompt([flag(1), flag(2, "warning")], { when: "edit" });
    expect(text.split("\n")).toEqual([
      "RepoMind: your last edit introduced 2 structural problems. Fix them now, while the change is fresh:",
      "1. [error] problem 1 (src/f1.ts)",
      "   Fix: do 1",
      "2. [warning] problem 2 (src/f2.ts)",
      "   Fix: do 2",
      "Change only what these need. Then call repomind_session_report (or run `repomind report`) to confirm none remain.",
    ]);
    expect(fixPrompt([flag(1)], { when: "stop" })).toMatch(/^RepoMind: before you finish, fix the structural problem this session introduced:/);
    expect(fixPrompt([flag(1)])).toMatch(/^Fix this structural problem found by RepoMind:/);
  });

  it("caps the list", () => {
    const text = fixPrompt([1, 2, 3, 4].map((i) => flag(i)), { max: 2 });
    expect(text).toContain("2. [error] problem 2");
    expect(text).not.toContain("problem 3");
    expect(text).toContain("… and 2 more");
  });
});
