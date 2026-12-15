/**
 * Queries for coding agents (RM-1808): find files by name, suggest paths for typos, and check a
 * planned change before it is made. Pure and deterministic, like the rest of the query layer.
 */
import { EdgeFlags, FileFlags, type EntryReason, type RepoGraph } from "../graph/types";
import { impact, type GraphIndex } from "./index";
import { repoAreas, type RepoAreas } from "./overview";

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** Edit distance with an early exit once every cell exceeds `max`. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length]!;
}

/** Paths in the graph closest to `input` (a typo, a wrong folder, a missing extension). */
export function closestPaths(graph: RepoGraph, input: string, limit = 5): string[] {
  const wanted = input.replace(/^\.\//, "").replace(/\\/g, "/").toLowerCase();
  const wantedBase = basename(wanted);
  const wantedStem = wantedBase.replace(/\.[^.]+$/, "");
  const scored: Array<{ path: string; rank: number[] }> = [];
  for (const f of graph.files) {
    const p = f.path.toLowerCase();
    const base = basename(p);
    const stem = base.replace(/\.[^.]+$/, "");
    const suffix = p.endsWith(`/${wanted}`) || p === wanted ? 0 : 1;
    const baseDistance = Math.min(editDistance(wantedBase, base, 6), editDistance(wantedStem, stem, 6) + 1);
    if (suffix === 1 && baseDistance > Math.max(2, Math.floor(wantedBase.length / 3))) continue;
    scored.push({ path: f.path, rank: [suffix, baseDistance, editDistance(wanted, p, 40)] });
  }
  return scored
    .sort((a, b) => {
      for (let i = 0; i < 3; i++) if (a.rank[i] !== b.rank[i]) return a.rank[i]! - b.rank[i]!;
      return compare(a.path, b.path);
    })
    .slice(0, limit)
    .map((s) => s.path);
}

const STOP_WORDS = new Set(
  "a an and are code does file files find for handle handles how in is it of on or the to where which with what".split(
    " ",
  ),
);

/** "useAuthSession.tsx" → ["use", "auth", "session", "tsx"]. */
function tokens(text: string): string[] {
  return text
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export interface FoundFile {
  path: string;
  /** Query terms the path matched. */
  matched: string[];
  /** Files importing it. */
  importers: number;
}

/**
 * Files whose path matches the query terms ("auth session", "useCart", "payment webhook"), most
 * terms matched first, then the strength of the match (file name over folder), then how widely
 * the file is imported. No model, no file contents: names and the graph only.
 */
export function findFiles(ix: GraphIndex, query: string, limit = 15): FoundFile[] {
  const terms = [...new Set(tokens(query).filter((t) => !STOP_WORDS.has(t)))];
  if (terms.length === 0) return [];
  const results: Array<FoundFile & { score: number }> = [];
  ix.graph.files.forEach((f, i) => {
    if (f.kind === "asset") return;
    const lower = f.path.toLowerCase();
    const base = basename(f.path);
    const baseTokens = new Set(tokens(base.replace(/\.[^.]+$/, "")));
    const dirTokens = new Set(tokens(f.path.slice(0, f.path.length - base.length)));
    const matched: string[] = [];
    let score = 0;
    for (const t of terms) {
      let s = 0;
      if (baseTokens.has(t)) s = 10;
      else if (base.toLowerCase().includes(t)) s = 6;
      else if (dirTokens.has(t)) s = 4;
      else if (lower.includes(t)) s = 2;
      if (s > 0) {
        matched.push(t);
        score += s;
      }
    }
    if (matched.length === 0) return;
    if (f.kind === "test" || f.kind === "story" || f.kind === "generated") score -= 3;
    results.push({ path: f.path, matched, importers: ix.fanIn[i]!, score });
  });
  return results
    .sort(
      (a, b) =>
        b.matched.length - a.matched.length ||
        b.score - a.score ||
        b.importers - a.importers ||
        compare(a.path, b.path),
    )
    .slice(0, limit)
    .map(({ score: _score, ...rest }) => rest);
}

export interface ChangedFileFacts {
  path: string;
  kind: string;
  /** Files importing it directly (any import). */
  importers: number;
  entryReasons: EntryReason[];
  /** Other files in its import cycle (runtime imports), if any. */
  cycleWith: string[];
  unresolvedImports: string[];
  barrel: boolean;
  area: string | null;
  /** 0 = bottom layer. */
  layer: number | null;
}

export interface ChangeCheck {
  files: ChangedFileFacts[];
  /** Paths that aren't in the graph (new files, or typos: see `suggestions`). */
  unknown: Array<{ path: string; suggestions: string[] }>;
  /** Everything that depends on the files at runtime, directly or not. */
  dependents: { total: number; direct: number; byDepth: number[]; typeOnlyExtra: number };
  /** Dependents per area, most first. */
  byArea: Array<{ area: string; count: number }>;
  /** Entry points among the dependents (pages, routes, package exports, binaries). */
  entryPoints: Array<{ path: string; reasons: EntryReason[] }>;
  /** Plain-language warnings, most serious first. */
  warnings: string[];
  layers: number;
}

/** What a change to `paths` would touch, and what to be careful about, before making it. */
export function checkChange(
  ix: GraphIndex,
  paths: string[],
  options: { intent?: "edit" | "delete" | "rename"; areas?: RepoAreas } = {},
): ChangeCheck {
  const graph = ix.graph;
  const intent = options.intent ?? "edit";
  const areas = options.areas ?? repoAreas(graph);
  const layerOf = new Map<string, number>();
  areas.layers.forEach((layer, l) => layer.forEach((d) => layerOf.set(d, l)));
  const entryOf = new Map(graph.entryPoints.map((e) => [e.file, e.reasons]));
  const cycleOf = new Map<number, number[]>();
  for (const c of graph.cycles) for (const f of c) cycleOf.set(f, c);
  const unresolvedOf = new Map<number, string[]>();
  for (const u of graph.diagnostics.unresolved) {
    if (!unresolvedOf.has(u.file)) unresolvedOf.set(u.file, []);
    unresolvedOf.get(u.file)!.push(u.specifier);
  }

  const known: number[] = [];
  const unknown: ChangeCheck["unknown"] = [];
  for (const p of [...new Set(paths)].sort(compare)) {
    const i = ix.pathIndex.get(p);
    if (i === undefined) unknown.push({ path: p, suggestions: closestPaths(graph, p, 3) });
    else known.push(i);
  }

  const files: ChangedFileFacts[] = known.map((i) => {
    const f = graph.files[i]!;
    const a = areas.areaOf[i]!;
    const area = a >= 0 ? areas.areas[a]!.dir : null;
    return {
      path: f.path,
      kind: f.kind,
      importers: ix.fanIn[i]!,
      entryReasons: entryOf.get(i) ?? [],
      cycleWith: (cycleOf.get(i) ?? []).filter((j) => j !== i).map((j) => graph.files[j]!.path),
      unresolvedImports: unresolvedOf.get(i) ?? [],
      barrel: (f.flags & FileFlags.BARREL) !== 0,
      area,
      layer: area !== null ? (layerOf.get(area) ?? null) : null,
    };
  });

  const runtime = known.length ? impact(ix, known) : { dependents: [], byDepth: [], entryPoints: [] };
  const all = known.length ? impact(ix, known, { includeTypeOnly: true }) : runtime;
  const byArea = new Map<string, number>();
  for (const d of runtime.dependents) {
    const a = areas.areaOf[d]!;
    const name = a >= 0 ? areas.areas[a]!.dir : "(other)";
    byArea.set(name, (byArea.get(name) ?? 0) + 1);
  }
  const touched = new Set(known);
  const directImporters = new Set<number>();
  for (const i of known)
    for (let e = ix.inOffsets[i]!; e < ix.inOffsets[i + 1]!; e++)
      if (!touched.has(ix.inSources[e]!)) directImporters.add(ix.inSources[e]!);

  const warnings: string[] = [];
  const typeOnlyImporters = (i: number) => {
    let n = 0;
    for (let e = ix.inOffsets[i]!; e < ix.inOffsets[i + 1]!; e++)
      if (ix.inFlags[e]! & EdgeFlags.TYPE_ONLY) n++;
    return n;
  };
  if (intent !== "edit") {
    for (const f of files) {
      if (f.importers > 0)
        warnings.push(
          `${intent === "delete" ? "Deleting" : "Renaming"} ${f.path} breaks ${f.importers} import${f.importers === 1 ? "" : "s"}: update every importer (repomind_dependents lists them).`,
        );
    }
  }
  for (const f of files) {
    if (f.entryReasons.some((r) => r !== "no-dependents"))
      warnings.push(
        `${f.path} is an entry point (${f.entryReasons.join(", ")}): its path and exports are public; moving or renaming it changes routes or package exports.`,
      );
  }
  if (runtime.dependents.length >= 50 || files.some((f) => f.importers >= 20)) {
    const widest = [...files].sort((a, b) => b.importers - a.importers)[0];
    warnings.push(
      `Shared code: ${runtime.dependents.length} files depend on this change at runtime${widest ? ` (${widest.path} has ${widest.importers} direct importers)` : ""}. Keep its exports backward compatible, or update the dependents in the same change.`,
    );
  }
  for (const f of files) {
    if (f.cycleWith.length)
      warnings.push(
        `${f.path} is in an import cycle with ${f.cycleWith.length} other file${f.cycleWith.length === 1 ? "" : "s"} (${f.cycleWith.slice(0, 3).join(", ")}${f.cycleWith.length > 3 ? ", …" : ""}): avoid adding imports that deepen it.`,
      );
    if (f.barrel) warnings.push(`${f.path} is a barrel (re-exports only): its exports reach every importer.`);
    if (f.unresolvedImports.length)
      warnings.push(
        `${f.path} already has unresolved imports: ${f.unresolvedImports.slice(0, 3).join(", ")}.`,
      );
    if (f.layer === 0 && areas.layers.length > 2 && f.importers > 0)
      warnings.push(
        `${f.path} is in the bottom layer (${f.area}); ${areas.layers.length - 1} layers build on it. Don't import from higher layers here.`,
      );
    if (f.importers > 0 && typeOnlyImporters(ix.pathIndex.get(f.path)!) === f.importers && intent === "edit")
      warnings.push(
        `${f.path} is imported for types only: type changes surface at compile time, not at runtime.`,
      );
  }
  for (const u of unknown) {
    if (intent === "edit" && u.suggestions.length)
      warnings.push(
        `${u.path} is not in the graph; did you mean ${u.suggestions.join(" or ")}? (A new file is fine.)`,
      );
  }

  return {
    files,
    unknown,
    dependents: {
      total: runtime.dependents.length,
      direct: directImporters.size,
      byDepth: runtime.byDepth.map((d) => d.length),
      typeOnlyExtra: all.dependents.length - runtime.dependents.length,
    },
    byArea: [...byArea]
      .map(([area, count]) => ({ area, count }))
      .sort((a, b) => b.count - a.count || compare(a.area, b.area)),
    entryPoints: runtime.entryPoints.map((i) => ({
      path: graph.files[i]!.path,
      reasons: entryOf.get(i) ?? [],
    })),
    warnings,
    layers: areas.layers.length,
  };
}
