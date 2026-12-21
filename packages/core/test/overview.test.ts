import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyze } from "../src/analyze";
import type { RepoGraph } from "../src/graph/types";
import { estimateTokens, overview, repoAreas } from "../src/query/overview";
import { analyzeTree, FIXED_NOW, FIXTURES } from "./helpers";

const fixture = async (name: string) =>
  (await analyze({ root: path.join(FIXTURES, name), concurrency: 1, now: FIXED_NOW })).graph;

describe("overview (RM-1806)", () => {
  const names = readdirSync(FIXTURES)
    .filter((n) => !n.startsWith("."))
    .sort();

  it.each(names)("%s matches its golden overview", async (name) => {
    const o = overview(await fixture(name), { title: name });
    expect(o.tokens).toBe(estimateTokens(o.text));
    await expect(`${o.text}\n`).toMatchFileSnapshot(
      path.join(FIXTURES, "..", "golden", "overview", `${name}.txt`),
    );
  });

  it("is identical across runs and fresh analyses", async () => {
    const [a, b] = await Promise.all([
      fixture("pnpm-monorepo-dist-main"),
      fixture("pnpm-monorepo-dist-main"),
    ]);
    expect(overview(a).text).toBe(overview(b).text);
    expect(overview(a).text).toBe(overview(a).text);
  });

  describe("on a 5,000-file monorepo", () => {
    // packages/{base,data,ui,app}: app → ui → data → base, base has a cycle; plus a src folder.
    let graph: RepoGraph;
    const files: Record<string, string | object> = {
      "package.json": { name: "big", private: true, workspaces: ["packages/*"] },
    };
    const layers = ["base", "data", "ui", "app"];
    layers.forEach((pkg, l) => {
      files[`packages/${pkg}/package.json`] = { name: `@big/${pkg}`, main: "src/index.ts" };
      files[`packages/${pkg}/src/index.ts`] = `export const ${pkg} = 1;\n`;
      for (let i = 0; i < 1250; i++) {
        const below = l > 0 ? `import { ${layers[l - 1]} } from "@big/${layers[l - 1]}";\n` : "";
        const local = i > 0 ? `import "../m${Math.floor((i - 1) / 50)}/f${i - 1}";\n` : "";
        const hub = `import "../index";\n`;
        files[`packages/${pkg}/src/m${Math.floor(i / 50)}/f${i}.ts`] =
          `${below}${local}${hub}import "react";\nexport const v${i} = ${i};\n`;
      }
    });
    files["packages/base/src/index.ts"] = 'import "./m0/f0";\nexport const base = 1;\n';

    it("fits the default budget and names the layers and core files", { timeout: 120_000 }, async () => {
      graph = await analyzeTree(files);
      expect(graph.files.length).toBeGreaterThanOrEqual(5000);
      const o = overview(graph);
      expect(o.tokens).toBeLessThanOrEqual(2000);
      expect(o.text).toContain("L0: packages/base");
      expect(o.text).toContain("L3: packages/app");
      expect(o.text).toMatch(/## Core files[^#]*packages\/\w+\/src\/index\.ts — [\d,]+ importers/);
      expect(o.text).toContain("react (");
      expect(o.text).toMatch(/1 cycle|cycles/);
      const { areas } = repoAreas(graph);
      expect(
        areas
          .slice(0, 4)
          .map((a) => a.dir)
          .sort(),
      ).toEqual(layers.map((p) => `packages/${p}`).sort());
    });

    it("keeps to small budgets, most important facts first", () => {
      for (const budgetTokens of [100, 250, 500, 1000]) {
        const o = overview(graph, { budgetTokens });
        expect(o.tokens).toBeLessThanOrEqual(budgetTokens);
        expect(o.omitted).toBeGreaterThanOrEqual(0);
        expect(o.text.split("\n")[0]).toBe("# Repository overview");
      }
      const tiny = overview(graph, { budgetTokens: 100 }).text;
      expect(tiny).toContain("files ·");
      const small = overview(graph, { budgetTokens: 250 }).text;
      expect(small).toContain("## Layers");
      // Bigger budgets only add lines.
      const lines = (b: number) => new Set(overview(graph, { budgetTokens: b }).text.split("\n"));
      const mid = lines(500);
      for (const l of lines(250)) if (!l.startsWith("…")) expect(mid.has(l)).toBe(true);
    });
  });

  it("splits a single-package repo under its main folder", async () => {
    const graph = await analyzeTree({
      "package.json": { name: "one", main: "src/app/main.ts" },
      "src/app/main.ts": 'import "../ui/button";\nimport "../core/store";\n',
      "src/ui/button.ts": 'import "../core/store";\nexport const b = 1;\n',
      "src/core/store.ts": "export const s = 1;\n",
      "src/core/util.ts": "export const u = 1;\n",
      "README.md": "# one\n",
    });
    const { areas, layers, standalone } = repoAreas(graph);
    expect(areas.map((a) => a.dir)).toEqual(["src/core", "src/app", "src/ui"]);
    expect(layers).toEqual([["src/core"], ["src/ui"], ["src/app"]]);
    expect(standalone).toEqual([]);
    expect(areas.find((a) => a.dir === "src/app")!.imports).toEqual([
      { area: "src/core", count: 1 },
      { area: "src/ui", count: 1 },
    ]);
  });
});
