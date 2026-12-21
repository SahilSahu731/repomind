/**
 * Near-duplicate functions (RM-1805): groups functions whose winnowed fingerprints overlap.
 * Pure and deterministic; browser-safe. Fingerprints come from local analysis
 * (`analyze({ fingerprints: true })`) and are not part of the graph.
 */
import type { FunctionPrint } from "../dupes/fingerprint";
import { fnvHex } from "./fnv";

export type { FunctionPrint };

export interface DuplicateFunction {
  /** `functionKey()`: the same function across edits. */
  key: string;
  path: string;
  name: string;
  line: number;
  endLine: number;
  tokens: number;
}

export interface DuplicateGroup {
  /** Stable while the same functions (by file and name) are involved: `dup:<8 hex>`. */
  id: string;
  /** Lowest overlap between two linked members, 0–1 (1: the same code up to names and literals). */
  similarity: number;
  /** Sorted by path, then line. */
  functions: DuplicateFunction[];
}

export interface DuplicateOptions {
  /** Least overlap (Jaccard over fingerprints) that links two functions. Default 0.7. */
  threshold?: number;
  /** Functions with fewer body tokens are ignored. Default 50. */
  minTokens?: number;
  /** Fingerprints shared by more functions than this are boilerplate and ignored. Default 30. */
  maxShared?: number;
  /** Most groups returned, largest and closest first. Default 200. */
  limit?: number;
}

/** The key that identifies a function across edits: its file and name (anonymous: its code). */
export function functionKey(path: string, fn: Pick<FunctionPrint, "name" | "prints">): string {
  return fn.name === "(anonymous)" ? `${path}\0(anonymous)\0${fn.prints.slice(0, 4).join(",")}` : `${path}\0${fn.name}`;
}

/** Groups near-duplicate functions across files (and within one). */
export function findDuplicates(
  byFile: ReadonlyMap<string, readonly FunctionPrint[]>,
  options: DuplicateOptions = {},
): DuplicateGroup[] {
  const threshold = options.threshold ?? 0.7;
  const minTokens = options.minTokens ?? 50;
  const maxShared = options.maxShared ?? 30;
  const limit = options.limit ?? 200;

  const fns: Array<{ path: string; fn: FunctionPrint }> = [];
  for (const path of [...byFile.keys()].sort()) {
    for (const fn of byFile.get(path)!) if (fn.tokens >= minTokens && fn.prints.length > 0) fns.push({ path, fn });
  }

  const postings = new Map<number, number[]>();
  fns.forEach(({ fn }, i) => {
    for (const p of fn.prints) {
      const list = postings.get(p);
      if (list) list.push(i);
      else postings.set(p, [i]);
    }
  });

  const parent = fns.map((_, i) => i);
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]!]!;
    return x;
  };
  const edges: Array<[number, number, number]> = [];
  const shared = new Map<number, number>();
  for (let i = 0; i < fns.length; i++) {
    shared.clear();
    const a = fns[i]!;
    for (const p of a.fn.prints) {
      const list = postings.get(p)!;
      if (list.length > maxShared) continue;
      for (const j of list) if (j > i) shared.set(j, (shared.get(j) ?? 0) + 1);
    }
    for (const [j, common] of shared) {
      const b = fns[j]!;
      const union = a.fn.prints.length + b.fn.prints.length - common;
      const sim = common / union;
      if (sim < threshold) continue;
      // A function and one nested inside it overlap by construction: not duplicates.
      if (a.path === b.path && a.fn.line <= b.fn.line && b.fn.endLine <= a.fn.endLine) continue;
      if (a.path === b.path && b.fn.line <= a.fn.line && a.fn.endLine <= b.fn.endLine) continue;
      edges.push([i, j, sim]);
      parent[find(i)] = find(j);
    }
  }

  const groups = new Map<number, { members: number[]; similarity: number }>();
  for (const [i, , sim] of edges) {
    const root = find(i);
    const g = groups.get(root) ?? { members: [], similarity: 1 };
    g.similarity = Math.min(g.similarity, sim);
    groups.set(root, g);
  }
  for (let i = 0; i < fns.length; i++) groups.get(find(i))?.members.push(i);

  const out: DuplicateGroup[] = [...groups.values()].map((g) => {
    const functions = g.members.map((i) => {
      const { path, fn } = fns[i]!;
      return { key: functionKey(path, fn), path, name: fn.name, line: fn.line, endLine: fn.endLine, tokens: fn.tokens };
    });
    const keys = functions.map((f) => f.key).sort();
    return { id: `dup:${fnvHex(keys.join("\n"))}`, similarity: Math.round(g.similarity * 100) / 100, functions };
  });
  out.sort(
    (a, b) =>
      b.functions.length - a.functions.length ||
      b.similarity - a.similarity ||
      (a.functions[0]!.path < b.functions[0]!.path ? -1 : a.functions[0]!.path > b.functions[0]!.path ? 1 : 0) ||
      a.functions[0]!.line - b.functions[0]!.line,
  );
  return out.slice(0, limit);
}

/** One line per group, for people and agents. */
export function formatDuplicates(groups: readonly DuplicateGroup[]): string {
  if (groups.length === 0) return "No near-duplicate functions.";
  const lines = [`Near-duplicate functions (${groups.length} ${groups.length === 1 ? "group" : "groups"}):`];
  for (const g of groups) {
    lines.push(`- ${g.functions.length} functions, ${Math.round(g.similarity * 100)}% alike:`);
    for (const f of g.functions) lines.push(`    ${f.path}:${f.line}-${f.endLine}  ${f.name}`);
  }
  return lines.join("\n");
}
