import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyze, type AnalyzeOptions } from "../src/analyze";
import type { RepoGraph } from "../src/graph/types";

export const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures");
export const FIXED_NOW = (): Date => new Date("2026-01-01T00:00:00.000Z");

/** Writes a file tree into a fresh temporary folder and returns its path. */
export function makeTree(files: Record<string, string | Buffer | object>): {
  root: string;
  cleanup: () => void;
} {
  const root = mkdtempSync(path.join(tmpdir(), "repomind-core-"));
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(
      full,
      typeof content === "string" || Buffer.isBuffer(content)
        ? content
        : `${JSON.stringify(content, null, 2)}\n`,
    );
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

export async function analyzeTree(
  files: Record<string, string | Buffer | object>,
  options: Partial<AnalyzeOptions> = {},
): Promise<RepoGraph> {
  const { root, cleanup } = makeTree(files);
  try {
    return (await analyze({ root, concurrency: 1, now: FIXED_NOW, ...options })).graph;
  } finally {
    cleanup();
  }
}

/** Edges as readable "from -> to" strings with flag names. */
export function edgeList(graph: RepoGraph): string[] {
  return graph.edges.map(
    ([f, t, flags]) => `${graph.files[f]!.path} -> ${graph.files[t]!.path} [${flagNames(flags)}]`,
  );
}

export function packageEdgeList(graph: RepoGraph): string[] {
  return graph.packageEdges.map(
    ([f, p, flags]) => `${graph.files[f]!.path} -> ${graph.packages[p]!.name} [${flagNames(flags)}]`,
  );
}

export function flagNames(flags: number): string {
  const names = ["STATIC", "DYNAMIC", "REQUIRE", "TYPE_ONLY", "REEXPORT", "SIDE_EFFECT"];
  return names.filter((_, i) => flags & (1 << i)).join("|");
}

export function entryList(graph: RepoGraph): string[] {
  return graph.entryPoints.map((e) => `${graph.files[e.file]!.path}: ${e.reasons.join(",")}`);
}

/**
 * A time budget for perf assertions. Exact in `pnpm test:perf`
 * (REPOMIND_PERF_STRICT=1, run alone); 3× slack in the regular suite, which
 * shares the CPU with other tasks.
 */
export function budget(ms: number): number {
  return process.env.REPOMIND_PERF_STRICT === "1" ? ms : ms * 3;
}
