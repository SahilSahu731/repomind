/**
 * Health checks (RM-1804): structure turned into flags a person understands without reading code.
 * Every check compares against a baseline (the start of an agent session, a git ref), so only
 * what the change introduced is flagged — never the repository's existing debt. Pure and
 * deterministic.
 */
import { diffGraphs, type GraphDiff } from "../graph/diff";
import { EdgeFlags, type ImportSite, type RepoGraph } from "../graph/types";
import type { DuplicateFunction, DuplicateGroup } from "./duplicates";
import { fnvHex } from "./fnv";
import { repoAreas, type RepoAreas } from "./overview";

export const FLAG_KINDS = [
  "cycle-introduced",
  "cycle-grown",
  "broken-import",
  "layer-violation",
  "god-file",
  "duplicate-function",
  "orphan",
] as const;
export type FlagKind = (typeof FLAG_KINDS)[number];

export interface HealthFlag {
  /** Stable across runs for the same finding: `<kind>:<8 hex>`. */
  id: string;
  kind: FlagKind;
  severity: "error" | "warning" | "info";
  /** Files involved, most relevant first. */
  files: string[];
  /** 1-based line in `files[0]` of the import at fault, when the flag is about one import. */
  line?: number;
  /** One line, for people. */
  message: string;
  /** An instruction to paste (or send) back to the coding agent. */
  fix: string;
}

export interface HealthOptions {
  /** A diff of the same two graphs, if already computed. */
  diff?: GraphDiff;
  /** Areas of the baseline, if already computed. */
  baseAreas?: RepoAreas;
  /**
   * Layers to enforce instead of the inferred ones, bottom first: each a list of folders
   * (from `.repomind.yml` once S12 lands). A file belongs to the longest matching folder.
   */
  layers?: string[][];
  /**
   * Near-duplicate functions now (`findDuplicates`) and the `functionKey`s that existed at the
   * baseline. A group with a function added since is flagged (RM-1805).
   */
  duplicates?: { groups: readonly DuplicateGroup[]; baseFunctions: ReadonlySet<string> };
}

/** Below this many source files, size distributions say nothing: no god-file flags. */
const MIN_FILES_FOR_STATS = 30;

/**
 * Files run on their own by convention, never imported: scripts, benchmarks, examples, workers
 * (loaded by URL), and framework files picked up by name.
 */
const STANDALONE =
  /(^|\/)(scripts?|bin|bench|benchmarks?|examples?|demos?|tools|e2e|playground|__mocks__|__fixtures__)\/|(^|\/|\.)worker\.[cm]?[jt]sx?$|(^|\/)mdx-components\.[jt]sx?$/;

const flagId = (kind: FlagKind, key: string) => `${kind}:${fnvHex(`${kind}\0${key}`)}`;

const SEVERITY_RANK = { error: 0, warning: 1, info: 2 } as const;

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]!;
}

function list(paths: string[], max = 4): string {
  return paths.length <= max
    ? paths.join(", ")
    : `${paths.slice(0, max).join(", ")} and ${paths.length - max} more`;
}

/**
 * Importers per file, value imports only: a module of shared types imported everywhere couples
 * nothing at runtime and isn't a god file for it.
 */
function valueFanIn(graph: RepoGraph): Uint32Array {
  const counts = new Uint32Array(graph.files.length);
  for (const [from, to, flags] of graph.edges) if (from !== to && !(flags & EdgeFlags.TYPE_ONLY)) counts[to]!++;
  return counts;
}

/** Thresholds above which a source file counts as a god file, from the repo's own distribution. */
export function godFileThresholds(graph: RepoGraph): { loc: number; fanIn: number } | null {
  const source = graph.files.map((f, i) => ({ f, i })).filter(({ f }) => f.kind === "source");
  if (source.length < MIN_FILES_FOR_STATS) return null;
  const fanIn = valueFanIn(graph);
  const locs = source.map(({ f }) => f.loc).sort((a, b) => a - b);
  const fans = source.map(({ i }) => fanIn[i]!).sort((a, b) => a - b);
  // Far above the repo's own norm: past the 99th percentile *and* several times the 90th, with
  // floors so tiny repos with uniform small files don't flag ordinary ones.
  return {
    loc: Math.max(percentile(locs, 0.99), 3 * percentile(locs, 0.9), 400),
    fanIn: Math.max(percentile(fans, 0.99), 3 * percentile(fans, 0.9), 15),
  };
}

/** Flags for what changed from `base` to `current`, most serious first. */
export function healthFlags(base: RepoGraph, current: RepoGraph, options: HealthOptions = {}): HealthFlag[] {
  const diff = options.diff ?? diffGraphs(base, current);
  const flags: HealthFlag[] = [];
  let currentIndex: Map<string, number> | undefined;
  /** Line of the first import site in `file` that matches. */
  const siteLine = (file: string, match: (s: ImportSite) => boolean): number | undefined => {
    currentIndex ??= new Map(current.files.map((f, i) => [f.path, i]));
    const i = currentIndex.get(file);
    return i === undefined ? undefined : current.importSites?.find((s) => s.file === i && match(s))?.line;
  };
  const withLine = (flag: HealthFlag, line: number | undefined): HealthFlag =>
    line === undefined ? flag : { ...flag, line };

  // Cycles introduced, or grown to take in more files.
  for (const cycle of diff.cycles.introduced) {
    const self = cycle.length === 1;
    flags.push({
      id: flagId("cycle-introduced", cycle.join("\n")),
      kind: "cycle-introduced",
      severity: "error",
      files: cycle,
      message: self ? `${cycle[0]} now imports itself.` : `New import cycle between ${list(cycle)}.`,
      fix: self
        ? `Remove the import of ${cycle[0]} from itself.`
        : `Break the import cycle between ${list(cycle, 8)}: move the code they share into a new module that imports none of them, or invert one of the imports (pass the value in instead of importing it). Then call repomind_session_report to confirm no cycle remains.`,
    });
  }
  for (const c of diff.cycles.changed) {
    if (c.after.length <= c.before.length) continue;
    const joined = c.after.filter((p) => !c.before.includes(p));
    flags.push({
      id: flagId("cycle-grown", c.after.join("\n")),
      kind: "cycle-grown",
      severity: "warning",
      files: [...joined, ...c.before],
      message: `An existing import cycle grew from ${c.before.length} to ${c.after.length} files (now includes ${list(joined)}).`,
      fix: `${list(joined, 8)} joined an existing import cycle. Remove the new imports that close the loop (repomind_path from the file back to itself shows the chain), or move the shared code into a module outside the cycle.`,
    });
  }

  // Broken imports.
  for (const u of diff.unresolved.added) {
    if (!u.code.startsWith("UNRESOLVED_")) continue;
    const line = siteLine(u.path, (s) => s.specifier === u.specifier);
    flags.push(withLine({
      id: flagId("broken-import", `${u.path}\n${u.specifier}`),
      kind: "broken-import",
      severity: "error",
      files: [u.path],
      message: `${u.path} imports "${u.specifier}", which doesn't resolve.`,
      fix: `In ${u.path}, the import "${u.specifier}" points to nothing (${u.code}). Fix the path or create the missing module; use repomind_find to locate the file you meant.`,
    }, line));
  }

  // Layer violations: new value imports pointing from a lower layer to a higher one, judged by the
  // baseline's layers (so the change itself can't reshape the architecture it is judged by).
  if (diff.edges.added.length || diff.edges.changed.length) {
    const { layerOf, inverts } = layerLookup(base, current, options);
    const candidates = [
      ...diff.edges.added.filter((e) => !(e.flags & EdgeFlags.TYPE_ONLY)),
      // Type-only imports that became value imports cross layers at runtime now.
      ...diff.edges.changed
        .filter((e) => e.before & EdgeFlags.TYPE_ONLY && !(e.after & EdgeFlags.TYPE_ONLY))
        .map((e) => ({ from: e.from, to: e.to })),
    ];
    for (const e of candidates) {
      const from = layerOf(e.from);
      const to = layerOf(e.to);
      if (!from || !to || from.area === to.area || !inverts(from, to)) continue;
      const target = (currentIndex ??= new Map(current.files.map((f, i) => [f.path, i]))).get(e.to);
      const line = siteLine(e.from, (s) => s.to === target && !(s.flags & EdgeFlags.TYPE_ONLY));
      flags.push(withLine({
        id: flagId("layer-violation", `${e.from}\n${e.to}`),
        kind: "layer-violation",
        severity: "warning",
        files: [e.from, e.to],
        message: `${e.from} (${from.area}, layer ${from.layer}) now imports ${e.to} (${to.area}, layer ${to.layer}): a lower layer depending on a higher one.`,
        fix: `${e.from} is in ${from.area}, which sits below ${to.area}; it must not import ${e.to}. Move what it needs from ${e.to} down into ${from.area} (or a module both can import), or have the caller in ${to.area} pass it in. Then remove the import.`,
      }, line));
    }
  }

  // God files: files that crossed the repo's own size or fan-in thresholds in this change.
  // Judged against the baseline's distribution: the growing file must not raise its own bar.
  const now = godFileThresholds(base);
  if (now) {
    const baseIndex = new Map(base.files.map((f, i) => [f.path, i]));
    const baseFan = valueFanIn(base);
    const curFan = valueFanIn(current);
    // A package's public entry (main/exports) is meant to be imported widely: size only.
    const publicEntry = new Uint8Array(current.files.length);
    for (const e of current.entryPoints)
      if (e.reasons.some((r) => r === "package-main" || r === "package-exports")) publicEntry[e.file] = 1;
    current.files.forEach((f, i) => {
      if (f.kind !== "source") return;
      const j = baseIndex.get(f.path);
      const was = j === undefined ? { loc: 0, fan: 0 } : { loc: base.files[j]!.loc, fan: baseFan[j]! };
      const bigNow = f.loc > now.loc;
      const wideNow = !publicEntry[i] && curFan[i]! > now.fanIn;
      const crossedLoc = bigNow && was.loc <= now.loc;
      const crossedFan = wideNow && was.fan <= now.fanIn;
      if (!crossedLoc && !crossedFan) return;
      const why = [
        crossedLoc ? `${f.loc} lines (this repo's threshold: ${now.loc})` : "",
        crossedFan ? `${curFan[i]} runtime importers (threshold: ${now.fanIn})` : "",
      ].filter(Boolean);
      flags.push({
        id: flagId("god-file", f.path),
        kind: "god-file",
        severity: "warning",
        files: [f.path],
        message: `${f.path} is growing into a god file: ${why.join(", ")}.`,
        fix: crossedLoc
          ? `${f.path} now has ${f.loc} lines, far more than most files here. Split it by responsibility into smaller modules in the same folder; keep ${f.path} as a thin re-export only if many files import it.`
          : `${f.path} is now imported by ${curFan[i]} files. Check that it has one clear job; split unrelated helpers into their own modules so changes to one don't ripple through every importer.`,
      });
    });
  }

  // New orphans: source files nothing imports that aren't entry points (only "no-dependents").
  const isOrphan = (g: RepoGraph) => {
    const imported = new Uint8Array(g.files.length);
    for (const [from, to] of g.edges) if (from !== to) imported[to] = 1;
    const entry = new Uint8Array(g.files.length);
    for (const e of g.entryPoints) if (e.reasons.some((r) => r !== "no-dependents")) entry[e.file] = 1;
    return (i: number) =>
      g.files[i]!.kind === "source" && !imported[i] && !entry[i] && !STANDALONE.test(g.files[i]!.path);
  };
  const orphanNow = isOrphan(current);
  const orphanBefore = isOrphan(base);
  const baseIndex = new Map(base.files.map((f, i) => [f.path, i]));
  current.files.forEach((f, i) => {
    if (!orphanNow(i)) return;
    const j = baseIndex.get(f.path);
    if (j !== undefined && orphanBefore(j)) return;
    const isNew = j === undefined;
    flags.push({
      id: flagId("orphan", f.path),
      kind: "orphan",
      severity: "info",
      files: [f.path],
      message: isNew ? `${f.path} is new and nothing imports it.` : `Nothing imports ${f.path} any more.`,
      fix: isNew
        ? `${f.path} was added but nothing imports it and it isn't an entry point. Import it where it's meant to be used, or delete it if it isn't needed.`
        : `${f.path} lost its last importer and is now unused. Delete it if it's dead code, or restore the import if removing it was a mistake.`,
    });
  });

  for (const group of options.duplicates?.groups ?? []) {
    const fresh = group.functions.filter((f) => !options.duplicates!.baseFunctions.has(f.key));
    if (fresh.length === 0) continue;
    const others = group.functions.filter((f) => !fresh.includes(f));
    const [first] = fresh;
    const where = (f: DuplicateFunction) => `${f.name === "(anonymous)" ? "a function" : `${f.name}()`} in ${f.path} (lines ${f.line}–${f.endLine})`;
    const target = others[0] ?? group.functions.find((f) => f !== first)!;
    const pct = Math.round(group.similarity * 100);
    flags.push({
      id: flagId("duplicate-function", group.id),
      kind: "duplicate-function",
      severity: "warning",
      files: [...new Set([first!.path, ...group.functions.filter((f) => f !== first).map((f) => f.path)])],
      line: first!.line,
      message: `${where(first!)} is ${pct}% the same code as ${where(target)}${group.functions.length > 2 ? ` and ${group.functions.length - 2} more` : ""}.`,
      fix: others.length > 0
        ? `${where(first!)} duplicates the existing ${where(target)}. Reuse the existing function (export it if needed) instead of keeping a second copy, unless the two are meant to diverge.`
        : `${where(first!)} and ${where(target)} are near-copies, both added in this change. Keep one and call it from both places.`,
    });
  }

  const order = new Map(FLAG_KINDS.map((k, i) => [k, i]));
  return flags.sort(
    (a, b) =>
      SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] ||
      order.get(a.kind)! - order.get(b.kind)! ||
      (a.files[0]! < b.files[0]! ? -1 : a.files[0]! > b.files[0]! ? 1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}

/**
 * Flags as plain text, worst first: one line each, with the fix instruction below it unless
 * `fixes` is false. At most `max` flags (default 10); the rest are counted.
 */
export function formatHealthFlags(
  flags: readonly HealthFlag[],
  options: { max?: number; fixes?: boolean; indent?: string } = {},
): string {
  const { max = 10, fixes = true, indent = "" } = options;
  if (flags.length === 0) return `${indent}No health flags.`;
  const lines: string[] = [];
  for (const f of flags.slice(0, max)) {
    lines.push(`${indent}[${f.severity}] ${f.message}`);
    if (fixes) lines.push(`${indent}  Fix: ${f.fix}`);
  }
  if (flags.length > max) lines.push(`${indent}… and ${flags.length - max} more`);
  return lines.join("\n");
}

type Placed = { area: string; layer: number };

/**
 * Maps a path to its area and layer: explicit layers when given, else the baseline's inferred ones.
 * `inverts(from, to)` says whether an import from → to goes against the layering. With explicit
 * layers, any import up a layer does. With inferred layers, only an import into an area that
 * already depends on the importer's area does: two areas that never touched are siblings, not
 * one above the other, even if their inferred levels differ.
 */
function layerLookup(
  base: RepoGraph,
  current: RepoGraph,
  options: HealthOptions,
): { layerOf: (path: string) => Placed | null; inverts: (from: Placed, to: Placed) => boolean } {
  if (options.layers) {
    const folders = options.layers.flatMap((dirs, layer) =>
      dirs.map((d) => ({ dir: d.replace(/\/+$/, ""), layer })),
    );
    folders.sort((a, b) => b.dir.length - a.dir.length);
    return {
      layerOf: (p) => {
        const hit = folders.find((f) => p === f.dir || p.startsWith(`${f.dir}/`));
        return hit ? { area: hit.dir, layer: hit.layer } : null;
      },
      inverts: (from, to) => from.layer < to.layer,
    };
  }
  const baseAreas = options.baseAreas ?? repoAreas(base);
  const cyclic = new Set(baseAreas.cyclic.flat());
  const layerOfArea = new Map<string, number>();
  baseAreas.layers.forEach((dirs, l) => dirs.forEach((d) => layerOfArea.set(d, l)));
  const importsOf = new Map(baseAreas.areas.map((a) => [a.dir, a.imports.map((i) => i.area)]));
  const reachCache = new Map<string, Set<string>>();
  /** Areas `area` depends on in the baseline, directly or not. */
  const reach = (area: string): Set<string> => {
    let seen = reachCache.get(area);
    if (seen) return seen;
    seen = new Set();
    const stack = [area];
    while (stack.length) {
      for (const next of importsOf.get(stack.pop()!) ?? [])
        if (!seen.has(next)) {
          seen.add(next);
          stack.push(next);
        }
    }
    reachCache.set(area, seen);
    return seen;
  };
  // Area of each file in the current graph (new files included), by the current split.
  const currentAreas = repoAreas(current);
  const areaOfPath = new Map<string, string>();
  current.files.forEach((f, i) => {
    const a = currentAreas.areaOf[i]!;
    if (a >= 0) areaOfPath.set(f.path, currentAreas.areas[a]!.dir);
  });
  return {
    layerOf: (p) => {
      const area = areaOfPath.get(p);
      if (area === undefined || cyclic.has(area)) return null;
      const layer = layerOfArea.get(area);
      return layer === undefined ? null : { area, layer };
    },
    inverts: (from, to) => from.layer < to.layer && reach(to.area).has(from.area),
  };
}

/**
 * "Fix this" (RM-1809): one exact instruction for a coding agent, built from flags. `when` says
 * where it will be read: right after an edit, before the agent stops, or pasted by a person.
 */
export function fixPrompt(flags: readonly HealthFlag[], options: { when?: "edit" | "stop" | "manual"; max?: number } = {}): string {
  const { when = "manual", max = 8 } = options;
  if (flags.length === 0) return "";
  const n = flags.length;
  const head =
    when === "edit"
      ? `RepoMind: your last edit introduced ${n === 1 ? "a structural problem" : `${n} structural problems`}. Fix ${n === 1 ? "it" : "them"} now, while the change is fresh:`
      : when === "stop"
        ? `RepoMind: before you finish, fix ${n === 1 ? "the structural problem" : `the ${n} structural problems`} this session introduced:`
        : `Fix ${n === 1 ? "this structural problem" : `these ${n} structural problems`} found by RepoMind:`;
  const lines = [head];
  flags.slice(0, max).forEach((f, i) => {
    const where = f.files[0] ? ` (${f.files[0]}${f.line ? `:${f.line}` : ""})` : "";
    lines.push(`${i + 1}. [${f.severity}] ${f.message}${where}`);
    lines.push(`   Fix: ${f.fix}`);
  });
  if (n > max) lines.push(`… and ${n - max} more: run \`repomind report\` for the full list.`);
  lines.push(
    "Change only what these need. Then call repomind_session_report (or run `repomind report`) to confirm none remain.",
  );
  return lines.join("\n");
}
