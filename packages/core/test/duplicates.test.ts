import { appendFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { analyze } from "../src/analyze";
import { fingerprintFunctions, type FunctionPrint } from "../src/dupes/fingerprint";
import { FunctionIndex } from "../src/dupes/index";
import { findDuplicates, formatDuplicates } from "../src/query/duplicates";
import { healthFlags } from "../src/query/health";
import { FIXED_NOW, makeTree } from "./helpers";

/** RM-1805: near-duplicate functions, found without a model. */

const ORIGINAL = `
export function formatDuration(ms: number): string {
  // Whole seconds below a minute, then minutes and seconds.
  if (ms < 0) throw new RangeError("negative duration");
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) return \`\${seconds}s\`;
  const parts = [\`\${minutes}m\`];
  if (seconds > 0) parts.push(\`\${seconds}s\`);
  return parts.join(" ");
}
`;

/** The same function as an agent would rewrite it: new names, new literals, other formatting. */
const RENAMED = `
/** Turns milliseconds into "3m 4s". */
export const prettyElapsed = (elapsed: number): string => {
  if (elapsed < 0) throw new RangeError('elapsed must be positive')
  const secs = Math.floor(elapsed / 1e3)
  const mins = Math.floor(secs / 60)
  const rest = secs % 60
  if (mins === 0) return \`\${rest} sec\`
  const out = [\`\${mins} min\`]
  if (rest > 0) out.push(\`\${rest} sec\`)
  return out.join(", ")
}
`;

const UNRELATED = `
export function parseQuery(search: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const pair of search.replace(/^\\?/, "").split("&")) {
    if (!pair) continue;
    const [key, value = ""] = pair.split("=");
    result[decodeURIComponent(key!)] = decodeURIComponent(value.replace(/\\+/g, " "));
  }
  return result;
}

export class Cache<T> {
  private items = new Map<string, { value: T; at: number }>();
  get(key: string, maxAge: number): T | undefined {
    const hit = this.items.get(key);
    if (!hit) return undefined;
    if (Date.now() - hit.at > maxAge) {
      this.items.delete(key);
      return undefined;
    }
    return hit.value;
  }
}
`;

const prints = (files: Record<string, string>): Map<string, FunctionPrint[]> =>
  new Map(Object.entries(files).map(([p, text]) => [p, fingerprintFunctions(text, 20)]));

describe("fingerprintFunctions", () => {
  it("finds declarations, arrows and methods, with names and lines", () => {
    const fns = fingerprintFunctions(ORIGINAL + RENAMED + UNRELATED, 10);
    expect(fns.map((f) => f.name)).toEqual(["formatDuration", "prettyElapsed", "parseQuery", "get"]);
    expect(fns[0]!.line).toBe(2);
    expect(fns[0]!.endLine).toBe(12);
  });

  it("gives renamed copies the same fingerprints", () => {
    const [a] = fingerprintFunctions(ORIGINAL, 10);
    const [b] = fingerprintFunctions(RENAMED, 10);
    expect(a!.prints.length).toBeGreaterThan(5);
    expect(b!.prints).toEqual(a!.prints);
  });

  it("survives regexes, templates, JSX and broken code without throwing", () => {
    const tricky = `
      const re = /[/}]{2}/g; const t = \`a \${ { b: "}" }.b } c\`;
      function view(items) { return <ul>{items.map((i) => <li key={i}>don't {i}</li>)}</ul>; }
      function open( { if (`;
    expect(() => fingerprintFunctions(tricky, 1)).not.toThrow();
    expect(fingerprintFunctions(tricky, 1).map((f) => f.name)).toContain("view");
  });

  it("skips return types, object types included", () => {
    const fns = fingerprintFunctions("function f(a: number): { x: number; y: Array<{ z: 1 }> } { return { x: a, y: [] }; }", 1);
    expect(fns.map((f) => [f.name, f.tokens])).toEqual([["f", 12]]);
  });
});

describe("findDuplicates", () => {
  it("groups renamed copies across files and leaves unrelated functions alone", () => {
    const groups = findDuplicates(prints({ "src/time.ts": ORIGINAL, "src/ui/elapsed.ts": RENAMED, "src/query.ts": UNRELATED }), { minTokens: 20 });
    expect(groups).toHaveLength(1);
    expect(groups[0]!.functions.map((f) => `${f.path}:${f.name}`)).toEqual(["src/time.ts:formatDuration", "src/ui/elapsed.ts:prettyElapsed"]);
    expect(groups[0]!.similarity).toBe(1);
    expect(groups[0]!.id).toMatch(/^dup:[0-9a-f]{8}$/);
    expect(formatDuplicates(groups)).toContain("src/ui/elapsed.ts:3-12  prettyElapsed");
  });

  it("ignores tiny functions and functions nested in their twin", () => {
    const small = "export function a(x) { return x + 1; }\nexport function b(y) { return y + 1; }\n";
    expect(findDuplicates(prints({ "a.ts": small }))).toEqual([]);
    const nested = `function outer() { return function inner() { ${ORIGINAL.slice(ORIGINAL.indexOf("{") + 1, ORIGINAL.lastIndexOf("}"))} }; }`;
    expect(findDuplicates(prints({ "n.ts": nested }), { minTokens: 20 })).toEqual([]);
  });

  it("is deterministic and keeps the id when lines move", () => {
    const a = findDuplicates(prints({ "x.ts": ORIGINAL, "y.ts": RENAMED }), { minTokens: 20 });
    const b = findDuplicates(prints({ "y.ts": "\n\n" + RENAMED, "x.ts": ORIGINAL }), { minTokens: 20 });
    expect(b[0]!.id).toBe(a[0]!.id);
    expect(b[0]!.functions[1]!.line).toBe(a[0]!.functions[1]!.line + 2);
  });
});

describe("FunctionIndex", () => {
  const tree = {
    "package.json": { name: "dupes", main: "src/index.ts" },
    "src/index.ts": 'import "./time";\nimport "./ui/elapsed";\n',
    "src/time.ts": ORIGINAL,
    "src/ui/elapsed.ts": RENAMED,
    "src/time.test.ts": ORIGINAL,
  };

  it("fingerprints the graph's source files and refreshes only what changed", async () => {
    const { root, cleanup } = makeTree(tree);
    try {
      const { graph } = await analyze({ root, concurrency: 1, now: FIXED_NOW });
      const index = new FunctionIndex(root);
      await index.sync(graph, { chunk: 1 });
      // Tests are left out; files without big enough functions don't appear.
      expect([...index.functions.keys()]).toEqual(["src/time.ts", "src/ui/elapsed.ts"]);
      expect(findDuplicates(index.functions, { minTokens: 20 })).toHaveLength(1);
      const v = index.version;
      expect(index.update(["src/time.ts"])).toBe(false);
      expect(index.version).toBe(v);

      writeFileSync(path.join(root, "src/ui/elapsed.ts"), "export const nothing = 1;\n");
      utimesSync(path.join(root, "src/ui/elapsed.ts"), new Date(), new Date(Date.now() + 5000));
      expect(index.update(["src/ui/elapsed.ts"])).toBe(true);
      expect(index.version).toBe(v + 1);
      expect(findDuplicates(index.functions, { minTokens: 20 })).toEqual([]);

      rmSync(path.join(root, "src/time.ts"));
      expect(index.update(["src/time.ts"])).toBe(true);
      expect([...index.functions.keys()]).toEqual([]);
      appendFileSync(path.join(root, "src/new.ts"), ORIGINAL);
      expect(index.update(["src/new.ts"])).toBe(true);
      expect([...index.functions.keys()]).toEqual(["src/new.ts"]);
    } finally {
      cleanup();
    }
  });

  it("flags a copy added since the baseline, not copies that were already there", async () => {
    const { root, cleanup } = makeTree(tree);
    try {
      const { graph } = await analyze({ root, concurrency: 1, now: FIXED_NOW });
      const index = new FunctionIndex(root);
      await index.sync(graph);
      const groups = findDuplicates(index.functions, { minTokens: 20 });
      const before = new Set([groups[0]!.functions[0]!.key]);
      const flags = healthFlags(graph, graph, { duplicates: { groups, baseFunctions: before } });
      expect(flags.map((f) => f.kind)).toEqual(["duplicate-function"]);
      expect(flags[0]!.severity).toBe("warning");
      expect(flags[0]!.files).toEqual(["src/ui/elapsed.ts", "src/time.ts"]);
      expect(flags[0]!.message).toBe(
        "prettyElapsed() in src/ui/elapsed.ts (lines 3–12) is 100% the same code as formatDuration() in src/time.ts (lines 2–12).",
      );
      expect(flags[0]!.fix).toContain("Reuse the existing function");
      const all = new Set(groups[0]!.functions.map((f) => f.key));
      expect(healthFlags(graph, graph, { duplicates: { groups, baseFunctions: all } })).toEqual([]);
    } finally {
      cleanup();
    }
  });
});
