/**
 * What the compare page lists (RM-1204): problems the change introduced, then every structural
 * change, grouped. Pure, so the page and its tests agree. Paths are data: React escapes them.
 */
import { EdgeFlags, type GraphDiff, type HealthFlag } from "@repomind/core/graph";

export type Tone = "added" | "removed" | "changed" | "error" | "warning" | "info";

export interface ReportItem {
  /** Stable React key. */
  id: string;
  text: string;
  /** A second, quieter line. */
  detail?: string;
  tone: Tone;
  /** The file the map shows for this item; null when there is none (a package). */
  path: string | null;
}

export interface ReportSection {
  id: string;
  title: string;
  items: ReportItem[];
}

export interface CompareCounts {
  filesAdded: number;
  filesRemoved: number;
  filesChanged: number;
  importsAdded: number;
  importsRemoved: number;
  packagesAdded: number;
  packagesRemoved: number;
  cyclesIntroduced: number;
  cyclesResolved: number;
  problems: number;
}

export function compareCounts(diff: GraphDiff, flags: readonly HealthFlag[]): CompareCounts {
  return {
    filesAdded: diff.files.added.length,
    filesRemoved: diff.files.removed.length,
    filesChanged: diff.files.changed.length,
    importsAdded: diff.edges.added.length,
    importsRemoved: diff.edges.removed.length,
    packagesAdded: diff.packages.added.length,
    packagesRemoved: diff.packages.removed.length,
    cyclesIntroduced: diff.cycles.introduced.length,
    cyclesResolved: diff.cycles.resolved.length,
    problems: flags.length,
  };
}

/** The fix without the parts addressed to a coding agent's tools. */
export function readerFix(fix: string): string {
  return fix
    .split(/(?<=\.)\s+/)
    .filter((sentence) => !/\brepomind_[a-z_]+/.test(sentence))
    .join(" ");
}

const FLAG_TITLES: Record<HealthFlag["kind"], string> = {
  "cycle-introduced": "New import cycle",
  "cycle-grown": "Import cycle grew",
  "broken-import": "Broken import",
  "layer-violation": "Against the layering",
  "god-file": "Growing large file",
  "duplicate-function": "Copied function",
  orphan: "New file nothing imports",
};

const kindOf = (flags: number) =>
  [flags & EdgeFlags.TYPE_ONLY && "type-only", flags & EdgeFlags.DYNAMIC && "dynamic", flags & EdgeFlags.REEXPORT && "re-export"].filter(Boolean).join(", ");

const lines = (delta: number) => `${delta > 0 ? "+" : ""}${delta.toLocaleString("en-US")} ${Math.abs(delta) === 1 ? "line" : "lines"}`;

/** Every section with something in it, problems first. */
export function compareReport(diff: GraphDiff, flags: readonly HealthFlag[]): ReportSection[] {
  const sections: ReportSection[] = [
    {
      id: "problems",
      title: "Problems introduced",
      items: flags.map((f) => ({
        id: `flag:${f.id}`,
        text: FLAG_TITLES[f.kind] ?? f.kind,
        detail: `${f.message} ${readerFix(f.fix)}`.trim(),
        tone: f.severity,
        path: f.files[0] ?? null,
      })),
    },
    {
      id: "cycles",
      title: "Cycles",
      items: [
        ...diff.cycles.resolved.map((c) => ({ id: `cr:${c.join("|")}`, text: `Resolved: ${c.slice(0, 3).join(" ↔ ")}${c.length > 3 ? ` (+${c.length - 3})` : ""}`, tone: "added" as const, path: c[0] ?? null })),
        ...diff.cycles.changed.map((c) => ({
          id: `cc:${c.after.join("|")}`,
          text: `${c.after.length > c.before.length ? "Grew" : "Shrank"} from ${c.before.length} to ${c.after.length} files`,
          detail: c.after.slice(0, 4).join(" ↔ "),
          tone: "changed" as const,
          path: c.after[0] ?? null,
        })),
      ],
    },
    {
      id: "files",
      title: "Files",
      items: [
        ...diff.files.added.map((f) => ({ id: `fa:${f.path}`, text: f.path, detail: `Added · ${f.loc.toLocaleString("en-US")} lines`, tone: "added" as const, path: f.path })),
        ...diff.files.removed.map((f) => ({ id: `fr:${f.path}`, text: f.path, detail: "Removed", tone: "removed" as const, path: f.path })),
        ...diff.files.changed
          .filter((c) => c.changed.some((k) => k !== "bytes"))
          .map((c) => ({ id: `fc:${c.path}`, text: c.path, detail: c.changed.includes("loc") ? lines(c.after.loc - c.before.loc) : "Changed", tone: "changed" as const, path: c.path })),
      ],
    },
    {
      id: "imports",
      title: "Imports",
      items: [
        ...diff.edges.added.map((e) => ({ id: `ea:${e.from}>${e.to}`, text: `${e.from} → ${e.to}`, detail: kindOf(e.flags) ? `Added · ${kindOf(e.flags)}` : "Added", tone: "added" as const, path: e.from })),
        ...diff.edges.removed.map((e) => ({ id: `er:${e.from}>${e.to}`, text: `${e.from} → ${e.to}`, detail: "Removed", tone: "removed" as const, path: e.from })),
      ],
    },
    {
      id: "packages",
      title: "Packages",
      items: [
        ...diff.packages.added.map((p) => ({ id: `pa:${p.name}`, text: p.name, detail: "Now used", tone: "added" as const, path: null })),
        ...diff.packages.removed.map((p) => ({ id: `pr:${p.name}`, text: p.name, detail: "No longer used", tone: "removed" as const, path: null })),
      ],
    },
  ];
  return sections.filter((s) => s.items.length > 0);
}
