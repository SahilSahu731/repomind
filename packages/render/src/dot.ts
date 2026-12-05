import { serializeGraph, type RepoGraph } from "@repomind/core/graph";
import type { VisibleGraph, VisibleNode } from "@repomind/layout";
import { dotString } from "./escape";

/** Graphviz DOT of a visible graph (05 §4.6): expanded folders become clusters. */
export function renderDot(visible: VisibleGraph, options: { rankdir?: "LR" | "TB" } = {}): string {
  const children = new Map<string, VisibleNode[]>();
  for (const n of visible.nodes) {
    const key = n.parent ?? "";
    children.set(key, [...(children.get(key) ?? []), n]);
  }
  const lines = [
    "digraph repomind {",
    `  rankdir=${options.rankdir ?? "LR"};`,
    '  node [shape=box, style="rounded", fontname="Helvetica"];',
  ];
  let cluster = 0;
  const emit = (parent: string, indent: string): void => {
    for (const n of children.get(parent) ?? []) {
      if (n.expanded) {
        lines.push(`${indent}subgraph cluster_${cluster++} {`);
        lines.push(`${indent}  label="${dotString(n.label)}";`);
        emit(n.id, `${indent}  `);
        lines.push(`${indent}}`);
        continue;
      }
      const attrs = [`label="${dotString(n.kind === "group" ? `${n.label}/ (${n.count})` : n.label)}"`];
      if (n.kind === "package" || n.kind === "more") attrs.push('style="rounded,dashed"');
      if (n.kind === "group" || n.kind === "packages") attrs.push('style="rounded,filled"', 'fillcolor="#F0EEE6"');
      if (n.cycle) attrs.push('color="#C23B3B"');
      lines.push(`${indent}"${dotString(n.id)}" [${attrs.join(", ")}];`);
    }
  };
  emit("", "  ");
  for (const e of visible.edges) {
    const attrs: string[] = [];
    if (e.count > 1) attrs.push(`label="${e.count}"`, `penwidth=${Math.min(6, 1 + Math.log2(e.count)).toFixed(2)}`);
    if (e.typeOnly) attrs.push("style=dotted");
    else if (e.dynamicOnly) attrs.push("style=dashed");
    if (e.cycle) attrs.push('color="#C23B3B"');
    lines.push(`  "${dotString(e.from)}" -> "${dotString(e.to)}"${attrs.length ? ` [${attrs.join(", ")}]` : ""};`);
  }
  lines.push("}");
  return lines.join("\n") + "\n";
}

/** The graph as RepoMind graph format JSON (05 §2), with the stable serializer. */
export function exportJson(graph: RepoGraph): string {
  return serializeGraph(graph);
}
