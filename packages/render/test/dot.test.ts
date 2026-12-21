import { spawnSync } from "node:child_process";
import { parseGraph } from "./parseGraph";
import { aggregate } from "@repomind/layout";
import { describe, expect, it } from "vitest";
import { exportJson, renderDot } from "../src/index";
import { FIXTURES } from "./fixtures";

const hasDot = spawnSync("dot", ["-V"]).status === 0;
// CI installs Graphviz and sets REPOMIND_REQUIRE_DOT=1 so this can't silently skip there.
const requireDot = process.env.REPOMIND_REQUIRE_DOT === "1";

describe("renderDot", () => {
  it.runIf(hasDot || requireDot).each(FIXTURES.map((f) => [f.name, f] as const))(
    "is accepted by `dot -Tsvg`: %s",
    (_name, fixture) => {
      const dot = renderDot(aggregate(fixture.graph, fixture.view));
      const result = spawnSync("dot", ["-Tsvg"], { input: dot, encoding: "utf8" });
      expect(result.stderr).toBe("");
      expect(result.status).toBe(0);
      expect(result.stdout).toContain("<svg");
    },
  );

  it("quotes and escapes ids and labels, and uses clusters for expanded folders", () => {
    const hostile = FIXTURES.find((f) => f.name === "hostile")!;
    const dot = renderDot(aggregate(hostile.graph, hostile.view));
    expect(dot).toMatch(/^digraph repomind \{\n {2}rankdir=LR;/);
    expect(dot).toContain("subgraph cluster_0 {");
    expect(dot).toContain('a\\"b');
    // eslint-disable-next-line no-control-regex -- asserting that hostile control characters were stripped
    for (const line of dot.split("\n")) expect(line).not.toMatch(/[\u0000-\u0008‮]/);
  });

  it("exports JSON with the stable serializer", () => {
    const g = FIXTURES[0]!.graph;
    expect(exportJson(g)).toBe(exportJson(structuredClone(g)));
    expect(parseGraph(exportJson(g)).files).toHaveLength(g.files.length);
  });
});
