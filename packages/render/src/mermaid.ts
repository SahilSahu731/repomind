import type { VisibleEdge, VisibleGraph, VisibleNode } from "@repomind/layout";
import { mermaidLabel } from "./escape";

/**
 * Mermaid flowchart of a visible graph (05 §4.4): GitHub renders it natively in PR comments.
 * Labels are always quoted and entity-escaped (07 T9).
 */

export interface MermaidOptions {
  direction?: "LR" | "TB";
  /** At most this many nodes (default 25). */
  maxNodes?: number;
}

export interface MermaidResult {
  text: string;
  /** Nodes were left out to stay under `maxNodes`; say "Diagram trimmed to 25 nodes". */
  trimmed: boolean;
  nodes: number;
  edges: number;
}

const STYLES = [
  "classDef added fill:#E7F4EC,stroke:#2F8F5B",
  "classDef cycle stroke:#C23B3B,stroke-width:2px",
  "classDef changed stroke:#B7791F",
  "classDef removed stroke:#9C9A91,stroke-dasharray:4 3",
];
const ADDED_LINK = "stroke:#2F8F5B,stroke-width:2px";
const REMOVED_LINK = "stroke:#9C9A91,stroke-dasharray:4 3";

function shape(n: VisibleNode, id: string): string {
  const files = n.count === 1 ? "1 file" : `${n.count} files`;
  switch (n.kind) {
    case "group":
      return `${id}["${mermaidLabel(`${n.label}/`)}<br/>${mermaidLabel(files)}"]`;
    case "packages":
      return `${id}["${mermaidLabel(`Packages (${n.count})`)}"]`;
    case "package":
    case "more":
      return `${id}(["${mermaidLabel(n.label)}"])`;
    case "file":
      return `${id}["${mermaidLabel(n.label)}"]`;
  }
}

/** Which leaves to keep when there are too many: changed areas and new-edge endpoints first, then the busiest. */
function pick(leaves: VisibleNode[], edges: VisibleEdge[], max: number): Set<string> {
  if (leaves.length <= max) return new Set(leaves.map((n) => n.id));
  const degree = new Map<string, number>();
  const urgent = new Set<string>();
  for (const e of edges) {
    degree.set(e.from, (degree.get(e.from) ?? 0) + e.count);
    degree.set(e.to, (degree.get(e.to) ?? 0) + e.count);
    if (e.hasAdded || e.diff) {
      urgent.add(e.from);
      urgent.add(e.to);
    }
  }
  for (const n of leaves) if (n.diff) urgent.add(n.id);
  const ranked = [...leaves].sort(
    (a, b) =>
      Number(urgent.has(b.id)) - Number(urgent.has(a.id)) ||
      (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0) ||
      (a.id < b.id ? -1 : 1),
  );
  return new Set(ranked.slice(0, max).map((n) => n.id));
}

export function renderMermaid(visible: VisibleGraph, options: MermaidOptions = {}): MermaidResult {
  const max = options.maxNodes ?? 25;
  const leaves = visible.nodes.filter((n) => !n.expanded);
  const keep = pick(leaves, visible.edges, max);
  const ids = new Map<string, string>();
  const lines = [`flowchart ${options.direction ?? "LR"}`];
  for (const n of leaves) {
    if (!keep.has(n.id)) continue;
    const id = `n${ids.size}`;
    ids.set(n.id, id);
    lines.push(`  ${shape(n, id)}`);
  }

  const linkStyles: string[] = [];
  let edgeCount = 0;
  for (const e of visible.edges) {
    const from = ids.get(e.from);
    const to = ids.get(e.to);
    if (!from || !to) continue;
    const arrow = e.dynamicOnly || e.typeOnly || e.diff === "removed" ? "-.->" : "-->";
    lines.push(`  ${from} ${arrow}${e.count > 1 ? `|${e.count}|` : ""} ${to}`);
    if (e.diff === "added") linkStyles.push(`  linkStyle ${edgeCount} ${ADDED_LINK}`);
    else if (e.diff === "removed") linkStyles.push(`  linkStyle ${edgeCount} ${REMOVED_LINK}`);
    edgeCount++;
  }

  const byClass = new Map<string, string[]>();
  for (const n of leaves) {
    const id = ids.get(n.id);
    if (!id) continue;
    const cls = n.diff ?? (n.cycle ? "cycle" : undefined);
    if (!cls) continue;
    byClass.set(cls, [...(byClass.get(cls) ?? []), id]);
  }
  if (byClass.size > 0) {
    lines.push(...STYLES.map((s) => `  ${s}`));
    for (const [cls, list] of [...byClass].sort(([a], [b]) => (a < b ? -1 : 1)))
      lines.push(`  class ${list.join(",")} ${cls}`);
  }
  lines.push(...linkStyles);
  return { text: lines.join("\n"), trimmed: leaves.length > keep.size, nodes: ids.size, edges: edgeCount };
}
