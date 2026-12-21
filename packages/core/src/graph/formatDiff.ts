/**
 * Compact text rendering of a graph diff (RM-1803) for the CLI and MCP: a summary line, then the
 * changes that matter most first, within a line budget.
 */
import { FILE_FACTS, isEmptyGraphDiff, type DiffFile, type GraphDiff } from "./diff";
import { EdgeFlags, FileFlags } from "./types";

export interface FormatDiffOptions {
  /** Most lines to print, summary included. Default 60, minimum 3. */
  maxLines?: number;
}

const FILE_FLAG_NAMES: Record<number, string> = {
  [FileFlags.ENTRY]: "entry",
  [FileFlags.BARREL]: "barrel",
  [FileFlags.PARSE_ERROR]: "parse error",
  [FileFlags.TOO_LARGE]: "too large",
  [FileFlags.ORPHAN]: "orphan",
};

/** "type-only", "dynamic", "require", "re-export", "side-effect"; plain static imports say nothing. */
function edgeKind(flags: number): string {
  const kinds: string[] = [];
  if (flags & EdgeFlags.TYPE_ONLY) kinds.push("type-only");
  if (flags & EdgeFlags.DYNAMIC) kinds.push("dynamic");
  if (flags & EdgeFlags.REQUIRE) kinds.push("require");
  if (flags & EdgeFlags.REEXPORT) kinds.push("re-export");
  if (flags & EdgeFlags.SIDE_EFFECT) kinds.push("side-effect");
  return kinds.join(", ");
}

const withKind = (flags: number) => {
  const kind = edgeKind(flags);
  return kind ? ` (${kind})` : "";
};

function cycleText(paths: string[]): string {
  const shown = paths.slice(0, 4).join(" ↔ ");
  return paths.length > 4 ? `${shown} ↔ … (${paths.length} files)` : shown;
}

function fileChangeText(path: string, before: DiffFile, after: DiffFile, changed: string[]): string {
  const parts: string[] = [];
  for (const fact of FILE_FACTS) {
    if (!changed.includes(fact) || fact === "bytes" || fact === "flags") continue;
    if (fact === "loc") {
      const delta = after.loc - before.loc;
      parts.push(`${delta > 0 ? "+" : ""}${delta} ${Math.abs(delta) === 1 ? "line" : "lines"}`);
    } else parts.push(`${fact} ${before[fact]} → ${after[fact]}`);
  }
  if (changed.includes("flags")) {
    for (const [bit, name] of Object.entries(FILE_FLAG_NAMES)) {
      const b = before.flags & Number(bit);
      const a = after.flags & Number(bit);
      if (a && !b) parts.push(`now ${name}`);
      if (b && !a) parts.push(`no longer ${name}`);
    }
  }
  return `${path}: ${parts.length > 0 ? parts.join(", ") : "edited"}`;
}

/** Imports that point nowhere, as opposed to ones the engine can't follow (dynamic, unsupported). */
const isBroken = (u: { code: string }) => u.code.startsWith("UNRESOLVED_");

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function summaryLine(d: GraphDiff): string {
  const parts: string[] = [];
  const f = d.files;
  if (f.added.length || f.removed.length || f.changed.length)
    parts.push(
      `files +${f.added.length} -${f.removed.length}` + (f.changed.length ? ` ~${f.changed.length}` : ""),
    );
  const e = d.edges;
  if (e.added.length || e.removed.length || e.changed.length)
    parts.push(
      `imports +${e.added.length} -${e.removed.length}` + (e.changed.length ? ` ~${e.changed.length}` : ""),
    );
  if (d.packages.added.length || d.packages.removed.length)
    parts.push(`packages +${d.packages.added.length} -${d.packages.removed.length}`);
  if (d.cycles.introduced.length) parts.push(`${plural(d.cycles.introduced.length, "new cycle")}`);
  if (d.cycles.resolved.length) parts.push(`${plural(d.cycles.resolved.length, "cycle")} resolved`);
  if (d.cycles.changed.length) parts.push(`${plural(d.cycles.changed.length, "cycle")} changed`);
  const broken = d.unresolved.added.filter(isBroken).length;
  if (broken) parts.push(`${plural(broken, "broken import")}`);
  if (d.unresolved.added.length > broken) parts.push(`${d.unresolved.added.length - broken} unfollowable`);
  const fixed = d.unresolved.removed.filter(isBroken).length;
  if (fixed) parts.push(`${plural(fixed, "broken import")} fixed`);
  const pe = d.packageEdges;
  if (pe.added.length || pe.removed.length)
    parts.push(`package imports +${pe.added.length} -${pe.removed.length}`);
  const ep = d.entryPoints;
  if (ep.added.length || ep.removed.length)
    parts.push(`entry points +${ep.added.length} -${ep.removed.length}`);
  return `Graph changes: ${parts.join(" · ")}`;
}

/** Renders a diff as at most `maxLines` lines, most important changes first. */
export function formatGraphDiff(diff: GraphDiff, options: FormatDiffOptions = {}): string {
  if (isEmptyGraphDiff(diff)) return "No structural changes.";
  const maxLines = Math.max(3, options.maxLines ?? 60);

  const sections: Array<[title: string, items: string[]]> = [
    ["New cycles", diff.cycles.introduced.map(cycleText)],
    [
      "Broken imports",
      diff.unresolved.added.filter(isBroken).map((u) => `${u.path}: "${u.specifier}" (${u.code})`),
    ],
    [
      "Cycles changed",
      diff.cycles.changed.map((c) => `${c.before.length} → ${c.after.length} files: ${cycleText(c.after)}`),
    ],
    ["Entry points removed", diff.entryPoints.removed.map((e) => e.path)],
    ["Files removed", diff.files.removed.map((f) => f.path)],
    [
      "Files added",
      diff.files.added.map((f) => (f.loc > 0 ? `${f.path} (${plural(f.loc, "line")})` : f.path)),
    ],
    ["Imports added", diff.edges.added.map((e) => `${e.from} → ${e.to}${withKind(e.flags)}`)],
    ["Imports removed", diff.edges.removed.map((e) => `${e.from} → ${e.to}${withKind(e.flags)}`)],
    ["Packages added", diff.packages.added.map((p) => (p.kind === "npm" ? p.name : `${p.name} (${p.kind})`))],
    ["Packages removed", diff.packages.removed.map((p) => p.name)],
    ["Package imports added", diff.packageEdges.added.map((e) => `${e.from} → ${e.package}`)],
    [
      "Import kind changed",
      diff.edges.changed.map(
        (e) => `${e.from} → ${e.to}: ${edgeKind(e.before) || "static"} → ${edgeKind(e.after) || "static"}`,
      ),
    ],
    ["Entry points added", diff.entryPoints.added.map((e) => `${e.path} (${e.reasons.join(", ")})`)],
    ["Files changed", diff.files.changed.map((c) => fileChangeText(c.path, c.before, c.after, c.changed))],
    ["Cycles resolved", diff.cycles.resolved.map(cycleText)],
    [
      "Broken imports fixed",
      diff.unresolved.removed.filter(isBroken).map((u) => `${u.path}: "${u.specifier}"`),
    ],
    [
      "Imports RepoMind can't follow (new)",
      diff.unresolved.added.filter((u) => !isBroken(u)).map((u) => `${u.path}: ${u.specifier} (${u.code})`),
    ],
    ["Package imports removed", diff.packageEdges.removed.map((e) => `${e.from} → ${e.package}`)],
  ];

  const lines = [summaryLine(diff)];
  let hidden = 0;
  for (const [title, items] of sections) {
    if (items.length === 0) continue;
    // Room for the header, at least one item, and the trailing "not shown" line.
    const room = maxLines - lines.length - 1;
    if (room < 2 || (room < 3 && items.length > 1)) {
      hidden += items.length;
      continue;
    }
    lines.push(`${title} (${items.length}):`);
    const fit = items.length <= room - 1 ? items.length : room - 2;
    for (const item of items.slice(0, fit)) lines.push(`  ${item}`);
    if (fit < items.length) lines.push(`  … ${items.length - fit} more`);
  }
  if (hidden > 0) lines.push(`… ${plural(hidden, "more change")} not shown`);
  return lines.join("\n");
}
