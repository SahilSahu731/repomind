import { aggregate, layoutGraph } from "@repomind/layout";
import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { escapeXml, renderDiagramSvg, renderSvg, stripControl } from "../src/index";
import { FIXTURES, HOSTILE_NAMES, makeGraph } from "./fixtures";

const parseSvg = (svg: string): Document => {
  const doc = new new JSDOM("").window.DOMParser().parseFromString(svg, "image/svg+xml");
  expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
  return doc;
};

describe("renderSvg snapshots", () => {
  for (const fixture of FIXTURES)
    for (const theme of ["light", "dark", "auto"] as const)
      it(`${fixture.name} (${theme})`, async () => {
        const layout = await layoutGraph(aggregate(fixture.graph, fixture.view), { cache: false });
        const svg = renderSvg(layout, { theme, title: `${fixture.name} map`, footer: "repomind.dev · a1b2c3d" });
        parseSvg(svg);
        await expect(svg).toMatchFileSnapshot(`__snapshots__/${fixture.name}-${theme}.svg`);
      });
});

describe("hostile names (07 T8)", () => {
  it("never emits scripts, event handlers, foreignObject, or external references", async () => {
    const hostile = FIXTURES.find((f) => f.name === "hostile")!;
    const layout = await layoutGraph(aggregate(hostile.graph, hostile.view), { cache: false });
    const svg = renderSvg(layout, { theme: "auto", title: '<script>"t"</script>' });
    expect(svg).not.toMatch(/<script/i);
    expect(svg).not.toMatch(/<img/i);
    expect(svg).not.toMatch(/\son\w+=/i);
    expect(svg).not.toMatch(/foreignObject/i);
    expect(svg).not.toMatch(/(?:href|src)=/i);
    expect(svg).not.toMatch(/url\((?!#)/);
    expect(svg).not.toContain("\u0007");
    expect(svg).not.toContain("‮");
    const doc = parseSvg(svg);
    // Every element is one of ours.
    const allowed = new Set(["svg", "title", "style", "defs", "marker", "path", "rect", "g", "text", "circle"]);
    for (const el of Array.from(doc.getElementsByTagName("*"))) expect(allowed.has(el.tagName)).toBe(true);
    // The text survives as text.
    const texts = Array.from(doc.getElementsByTagName("text")).map((t) => t.textContent ?? "");
    // (middle-truncated to fit the box, but still the escaped text)
    expect(texts.some((t) => t.startsWith("<script>") && t.endsWith("script>.ts"))).toBe(true);
    expect(texts).toContain("a\"b'c&d.ts");
    expect(texts).toContain("@everyone ping.ts");
    expect(texts.some((t) => t.includes("…") && t.endsWith("end.ts"))).toBe(true);
  });

  it("escapes and strips in one helper", () => {
    expect(escapeXml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&apos;&amp;&apos;&lt;/a&gt;");
    expect(stripControl("a\u0000b\u001Fc‮d⁦e\nf")).toBe("abcdef");
    expect(stripControl("x\uD800y")).toBe("x�y");
    expect(HOSTILE_NAMES.length).toBeGreaterThan(5);
  });
});

describe("size and options", () => {
  it("keeps a typical 40-box diagram under 60 KB", async () => {
    const files: string[] = [];
    const edges: Array<[string, string]> = [];
    for (let a = 0; a < 10; a++)
      for (let b = 0; b < 4; b++)
        for (let c = 0; c < 10; c++) files.push(`src/area-${a}/module-${b}/file-${c}.ts`);
    // Typical structure: imports within a module, into the next area, and into a shared area.
    files.forEach((f, i) => {
      edges.push([f, files[i - (i % 10) + ((i + 3) % 10)]!]);
      edges.push([f, files[(i + 40) % files.length]!]);
      edges.push([f, files[i % 40]!]);
    });
    const graph = makeGraph({ files, edges: [...new Map(edges.filter(([a, b]) => a !== b).map((e) => [e.join(">"), e])).values()] });
    const svg = await renderDiagramSvg(graph, { theme: "auto", footer: "repomind.dev · a1b2c3d · 2 days ago" });
    const boxes = (svg.match(/<rect [^>]*class="(?:g\d|gx|file|pkg)/g) ?? []).length;
    expect(boxes).toBeGreaterThanOrEqual(30);
    expect(boxes).toBeLessThanOrEqual(60);
    expect(Buffer.byteLength(svg)).toBeLessThanOrEqual(60 * 1024);
  });

  it("scales to the requested width and keeps the aspect ratio", async () => {
    const f = FIXTURES[0]!;
    const layout = await layoutGraph(aggregate(f.graph, f.view));
    const svg = renderSvg(layout, { width: 800 });
    const [, w, h] = /width="([\d.]+)" height="([\d.]+)" viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)!;
    const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)!;
    expect(Number(w)).toBe(800);
    expect(Math.abs(Number(h) - (800 * Number(vb[2])) / Number(vb[1]))).toBeLessThanOrEqual(1);
  });

  it("adds dark overrides only for the auto theme", async () => {
    const f = FIXTURES[0]!;
    const layout = await layoutGraph(aggregate(f.graph, f.view));
    expect(renderSvg(layout, { theme: "auto" })).toContain("prefers-color-scheme:dark");
    expect(renderSvg(layout, { theme: "light" })).not.toContain("prefers-color-scheme");
    expect(renderSvg(layout, { theme: "dark" })).toContain("#0E0E0D");
  });
});
