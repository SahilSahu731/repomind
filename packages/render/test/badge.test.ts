import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { badgeForMetric, badgeWidths, formatCount, renderBadge } from "../src/index";

const require = createRequire(import.meta.url);
const { makeBadge } = require("badge-maker") as { makeBadge: (b: { label: string; message: string; color: string }) => string };

describe("renderBadge", () => {
  const summary = { files: 2412, cycles: 3, packages: 312 };
  for (const metric of ["files", "cycles", "packages", "map"] as const)
    it(`renders the ${metric} badge`, () => {
      expect(renderBadge(badgeForMetric(metric, summary))).toMatchSnapshot();
    });

  it("uses success for zero cycles and warning otherwise", () => {
    expect(badgeForMetric("cycles", { files: 1, cycles: 0, packages: 0 })).toMatchObject({ value: "0 cycles", color: "success" });
    expect(badgeForMetric("cycles", { files: 1, cycles: 1, packages: 0 })).toMatchObject({ value: "1 cycle", color: "warning" });
    expect(renderBadge({ value: "x", color: "success" })).toContain('fill="#2F7D4F"');
  });

  for (const color of ["success", "warning", "accent", "info", "neutral", "#123abc"] as const)
    it(`renders the ${color} color`, () => {
      expect(renderBadge({ value: "42 files", color })).toMatchSnapshot();
    });

  it("matches shields.io widths within 2 px", () => {
    const samples = ["2.4k files", "0 cycles", "312 packages", "view map", "WWW mmm iii", "Hello, World!", "@scope/pkg_name-1.0"];
    for (const value of samples) {
      const theirs = Number(/width="(\d+)"/.exec(makeBadge({ label: "repomind", message: value, color: "blue" }))![1]);
      expect(Math.abs(badgeWidths("repomind", value).total - theirs)).toBeLessThanOrEqual(2);
    }
  });

  it("escapes hostile values and rejects bad colors", () => {
    const svg = renderBadge({ label: "<b>", value: '"><script>x</script>', color: "#fff;background:url(x)" as `#${string}` });
    expect(svg).not.toContain("<script");
    expect(svg).not.toContain("url(x)");
    expect(svg).toContain("&lt;script&gt;");
  });

  it("formats counts", () => {
    expect([0, 999, 1000, 2412, 12_345, 999_999, 1_200_000].map(formatCount)).toEqual([
      "0", "999", "1k", "2.4k", "12k", "1000k", "1.2M",
    ]);
  });
});
