import { JSDOM } from "jsdom";
import { describe, expect, it } from "vitest";
import { EMBED_MAX_ITEMS, renderEmbedSvg, renderMessageSvg, scopeGraph } from "../src/index";
import { HOSTILE_NAMES, makeGraph } from "./fixtures";

/** RM-0901, RM-0906: README embeds stay small, readable, and inert. */

const parse = (svg: string): Document => {
  const doc = new new JSDOM("").window.DOMParser().parseFromString(svg, "image/svg+xml");
  expect(doc.getElementsByTagName("parsererror")).toHaveLength(0);
  return doc;
};
const texts = (svg: string): string[] => Array.from(parse(svg).getElementsByTagName("text")).map((t) => t.textContent ?? "");
const leaves = (svg: string): number => (svg.match(/class="chip"|class="file/g) ?? []).length;

/** `areas` folders under `root`, each with `per` files, every area importing the next. */
function areas(root: string, count: number, per: number) {
  const files: string[] = [];
  const edges: Array<[string, string]> = [];
  for (let a = 0; a < count; a++) for (let f = 0; f < per; f++) files.push(`${root}/area-${a}/file-${f}.ts`);
  for (let a = 0; a + 1 < count; a++) edges.push([`${root}/area-${a}/file-0.ts`, `${root}/area-${a + 1}/file-0.ts`]);
  return { files, edges };
}

describe("renderEmbedSvg", () => {
  it("opens the code, not the examples, and groups loose files", async () => {
    const src = areas("src", 5, 10);
    const examples = areas("examples", 5, 30);
    const graph = makeGraph({ files: [...src.files, ...examples.files, "src/index.ts", "src/types.ts"], edges: [...src.edges, ...examples.edges] });
    const t = texts((await renderEmbedSvg(graph))!);
    expect(t).toContain("area-0");
    expect(t).toContain("examples");
    expect(t.filter((x) => x === "area-0")).toHaveLength(1);
    expect(t).toContain("(files)");
    expect(t).not.toContain("index.ts");
  });

  it("shows the files of a small project", async () => {
    const graph = makeGraph({ files: ["index.ts", "parse.ts"], edges: [["index.ts", "parse.ts"]] });
    expect(texts((await renderEmbedSvg(graph))!)).toEqual(expect.arrayContaining(["index.ts", "parse.ts"]));
  });

  it("never shows more than 40 boxes, and says what it left out", async () => {
    const files = Array.from({ length: 90 }, (_, i) => `pkg-${i}/index.ts`);
    const svg = (await renderEmbedSvg(makeGraph({ files })))!;
    expect(leaves(svg)).toBe(EMBED_MAX_ITEMS);
    expect(svg).toContain("50 more not shown");
  });

  it("keeps folder labels legible and the size sane", async () => {
    const { files, edges } = areas("src", 30, 12);
    const svg = (await renderEmbedSvg(makeGraph({ files, edges }), { width: 800, theme: "auto", footer: "repomind.dev" }))!;
    const [, w, h, vw] = /width="([\d.]+)" height="([\d.]+)" viewBox="0 0 ([\d.]+)/.exec(svg)!;
    expect(Number(w)).toBe(800);
    expect(Number(h)).toBeLessThanOrEqual(800 * 1.5);
    expect((14 * 800) / Number(vw)).toBeGreaterThanOrEqual(7.5);
    expect(Buffer.byteLength(svg)).toBeLessThanOrEqual(60 * 1024);
  });

  it("limits folder levels with depth", async () => {
    const { files, edges } = areas("src", 3, 4);
    const graph = makeGraph({ files: [...files, ...areas("docs", 3, 12).files], edges });
    expect(texts((await renderEmbedSvg(graph, { depth: 1 }))!)).not.toContain("area-0");
    // An explicit depth opens side folders too.
    expect(texts((await renderEmbedSvg(graph, { depth: 2 }))!).filter((t) => t === "area-0")).toHaveLength(2);
  });

  it("focuses on one folder, or returns null when it doesn't exist", async () => {
    const graph = makeGraph({ files: ["packages/ui/a.ts", "packages/ui/b.ts", "packages/ui2/c.ts"], edges: [["packages/ui/a.ts", "packages/ui/b.ts"]], cycles: [["packages/ui/a.ts", "packages/ui2/c.ts"]] });
    const t = texts((await renderEmbedSvg(graph, { focus: "packages/ui/" }))!);
    expect(t).toEqual(expect.arrayContaining(["a.ts", "b.ts"]));
    expect(t).not.toContain("c.ts");
    expect(scopeGraph(graph, "packages/ui")!.cycles).toEqual([]);
    expect(await renderEmbedSvg(graph, { focus: "packages/u" })).toBeNull();
  });

  it("hides tests unless asked, and explains an empty picture", async () => {
    const graph = makeGraph({ files: ["a.ts", ["a.test.ts", "test"]] });
    expect(texts((await renderEmbedSvg(graph))!)).not.toContain("a.test.ts");
    expect(texts((await renderEmbedSvg(graph, { hide: { tests: false } }))!)).toContain("a.test.ts");
    expect(await renderEmbedSvg(makeGraph({ files: [["a.test.ts", "test"]] }))).toContain("Nothing to draw");
  });

  it("is deterministic", async () => {
    const graph = makeGraph(areas("src", 12, 10));
    expect(await renderEmbedSvg(graph)).toBe(await renderEmbedSvg(graph));
  });
});

describe("hostile names (07 T8)", () => {
  const inert = (svg: string) => {
    const doc = parse(svg);
    const allowed = new Set(["svg", "title", "style", "defs", "marker", "path", "rect", "g", "text", "circle"]);
    for (const el of Array.from(doc.getElementsByTagName("*"))) {
      expect(allowed.has(el.tagName), el.tagName).toBe(true);
      for (const a of Array.from(el.attributes)) expect(a.name).not.toMatch(/^on|href|src/i);
    }
    expect(svg).not.toMatch(/url\((?!#)/);
    // eslint-disable-next-line no-control-regex
    expect(svg).not.toMatch(/[\x00-\x08\x0b\x0c\x0e-\x1f‪-‮]/);
  };
  const evil = [...HOSTILE_NAMES, "</svg><script>alert(1)</script>/a.ts", "\"'&\u0000\u001b/b.ts", `${"x".repeat(500)}/${"y".repeat(500)}.ts`];

  it("stays inert as file and folder names", async () => {
    inert((await renderEmbedSvg(makeGraph({ files: evil })))!);
    inert((await renderEmbedSvg(makeGraph({ files: evil.flatMap((e, i) => Array.from({ length: 9 }, (_, k) => `${e}-${i}/${k}/f.ts`)) }), { title: evil[0]!, footer: evil[1]! }))!);
  });

  it("stays inert in messages", () => {
    for (const e of evil) inert(renderMessageSvg({ title: e, message: e, width: 400 }));
  });
});
