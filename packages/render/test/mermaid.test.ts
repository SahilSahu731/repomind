import { aggregate } from "@repomind/layout";
import { JSDOM } from "jsdom";
import { beforeAll, describe, expect, it } from "vitest";
import { mermaidLabel, renderMermaid } from "../src/index";
import { FIXTURES, makeGraph } from "./fixtures";

type Mermaid = { parse: (text: string) => Promise<unknown> };
let mermaid: Mermaid;

beforeAll(async () => {
  // Mermaid's parser needs a DOM for its sanitizer; jsdom is enough to parse (not render).
  const dom = new JSDOM("<!doctype html><html><body></body></html>");
  Object.assign(globalThis, { window: dom.window, document: dom.window.document });
  mermaid = ((await import("mermaid")) as unknown as { default: Mermaid }).default;
});

const NODE_LINE = /^ {2}n\d+(?:\["[^"]*"\]|\(\["[^"]*"\]\))$/;

describe("renderMermaid", () => {
  for (const fixture of FIXTURES)
    it(`parses with Mermaid: ${fixture.name}`, async () => {
      const { text } = renderMermaid(aggregate(fixture.graph, fixture.view));
      await expect(mermaid.parse(text)).resolves.toBeTruthy();
      expect(text).toMatchSnapshot();
    });

  it("keeps hostile labels inside their quotes", () => {
    const hostile = FIXTURES.find((f) => f.name === "hostile")!;
    const { text } = renderMermaid(aggregate(hostile.graph, hostile.view));
    const nodeLines = text.split("\n").filter((l) => /^ {2}n\d+[[(]/.test(l));
    expect(nodeLines.length).toBeGreaterThan(5);
    for (const line of nodeLines) expect(line).toMatch(NODE_LINE);
    expect(text).not.toMatch(/<script|<img|`/);
  });

  it("escapes everything outside the safe set", () => {
    expect(mermaidLabel('a"b')).toBe("a#quot;b");
    expect(mermaidLabel("x<y>`z`")).toBe("x#60;y#62;#96;z#96;");
    expect(mermaidLabel("src/@scope/pkg-1.ts")).toBe("src/@scope/pkg-1.ts");
    expect(mermaidLabel("é")).toBe("#233;");
  });

  it("styles added, cycle, and changed items", () => {
    const diff = FIXTURES.find((f) => f.name === "diff")!;
    const out = renderMermaid(aggregate(diff.graph, diff.view)).text;
    expect(out).toContain("classDef added fill:#E7F4EC,stroke:#2F8F5B");
    expect(out).toMatch(/class n\d+(,n\d+)* added/);
    expect(out).toMatch(/linkStyle \d+ stroke:#2F8F5B,stroke-width:2px/);
    const cycle = FIXTURES.find((f) => f.name === "cycle")!;
    expect(renderMermaid(aggregate(cycle.graph, cycle.view)).text).toMatch(/class n\d+(,n\d+)* cycle/);
  });

  it("trims to 25 nodes, keeping new-edge endpoints", async () => {
    const files = Array.from({ length: 40 }, (_, i) => `f${String(i).padStart(2, "0")}.ts`);
    const edges: Array<[string, string]> = files.slice(1).map((f, i) => [files[i]!, f]);
    const graph = makeGraph({ files, edges });
    const diff = {
      files: { added: ["f39.ts"], removed: [] },
      edges: { added: [["f38.ts", "f39.ts", 1]] as Array<[string, string, number]>, removed: [] },
    };
    const result = renderMermaid(aggregate(graph, { mode: "diff", diff, expanded: [] }));
    expect(result.trimmed).toBe(true);
    expect(result.nodes).toBe(25);
    expect(result.text).toContain('"f39.ts"');
    expect(result.text).toContain('"f38.ts"');
    await expect(mermaid.parse(result.text)).resolves.toBeTruthy();
  });
});
