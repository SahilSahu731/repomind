import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { aggregate, layoutGraph } from "@repomind/layout";
import { PNG } from "pngjs";
import { describe, expect, it } from "vitest";
import { renderSvg } from "../src/index";
import { INTER_FONT_FILES, renderPng } from "../src/png";
import { FIXTURES } from "./fixtures";

const GOLDEN = fileURLToPath(new URL("./__snapshots__/next-app-light.png", import.meta.url));

function diffRatio(a: PNG, b: PNG): number {
  expect([a.width, a.height]).toEqual([b.width, b.height]);
  let differ = 0;
  for (let i = 0; i < a.data.length; i += 4) {
    const d = Math.max(
      Math.abs(a.data[i]! - b.data[i]!),
      Math.abs(a.data[i + 1]! - b.data[i + 1]!),
      Math.abs(a.data[i + 2]! - b.data[i + 2]!),
      Math.abs(a.data[i + 3]! - b.data[i + 3]!),
    );
    if (d > 32) differ++;
  }
  return differ / (a.width * a.height);
}

describe("renderPng", () => {
  it("matches the golden image within a small pixel tolerance", async () => {
    const f = FIXTURES.find((x) => x.name === "next-app")!;
    const svg = renderSvg(await layoutGraph(aggregate(f.graph, f.view), { cache: false }), { theme: "light" });
    const png = renderPng(svg, { width: 600 });
    const actual = PNG.sync.read(png);
    expect(actual.width).toBe(600);
    if (!existsSync(GOLDEN) || process.env.UPDATE_GOLDEN === "1") writeFileSync(GOLDEN, png);
    expect(diffRatio(actual, PNG.sync.read(readFileSync(GOLDEN)))).toBeLessThan(0.005);
  });

  it("draws text with the bundled Inter files (no system fonts are loaded)", () => {
    for (const file of INTER_FONT_FILES) expect(existsSync(file)).toBe(true);
    const text = (family: string): number => {
      const png = PNG.sync.read(
        renderPng(
          `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="60"><text x="10" y="45" font-family="${family}" font-size="40">Hg</text></svg>`,
        ),
      );
      let ink = 0;
      for (let i = 3; i < png.data.length; i += 4) if (png.data[i]! > 0) ink++;
      return ink;
    };
    // With system fonts off, any text that shows up can only have come from Inter.
    expect(text("Inter")).toBeGreaterThan(200);
    expect(text("Inter")).toBe(text("Inter, sans-serif"));
  });
});
