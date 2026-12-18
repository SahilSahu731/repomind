/** Structure diffs as GitHub Markdown, shared by the CLI and the website (RM-1306, RM-1204). */
import { formatGraphDiff, type GraphDiff, type HealthFlag, type RepoGraph } from "@repomind/core/graph";
import { aggregate, toLayoutDiff } from "@repomind/layout";
import { renderMermaid } from "./mermaid";

/** A path as inline code in Markdown; file names may hold backticks and line breaks. */
export function codeSpan(text: string): string {
  const clean = text.replace(/[\r\n]+/g, " ");
  const longest = Math.max(0, ...(clean.match(/`+/g) ?? []).map((m) => m.length));
  const fence = "`".repeat(longest + 1);
  return longest ? `${fence} ${clean} ${fence}` : `${fence}${clean}${fence}`;
}

const MAX_ITEMS = 20;

function section(title: string, items: string[]): string[] {
  if (items.length === 0) return [];
  const rest = items.length - MAX_ITEMS;
  return [`**${title} (${items.length})**`, "", ...items.slice(0, MAX_ITEMS).map((i) => `- ${i}`), ...(rest > 0 ? [`- … and ${rest} more`] : []), ""];
}

/** The diff as GitHub Markdown (the CLI's `diff --format markdown`, the website's "Copy as Markdown"): a summary, a Mermaid diagram of what changed, problems, then the lists. */
export function renderDiffMarkdown(head: RepoGraph, diff: GraphDiff, flags: readonly HealthFlag[], label: string): string {
  const lines = [`### Structure changes since ${codeSpan(label)}`, "", formatGraphDiff(diff, { maxLines: 3 }).split("\n")[0]!, ""];
  if (diff.files.added.length + diff.files.removed.length + diff.edges.added.length + diff.edges.removed.length > 0) {
    const visible = aggregate(head, { mode: "diff", diff: toLayoutDiff(diff) });
    // Only what changed: changed imports with both their ends, and changed files.
    const edges = visible.edges.filter((e) => e.diff || e.hasAdded);
    const ends = new Set(edges.flatMap((e) => [e.from, e.to]));
    const m = renderMermaid({ ...visible, edges, nodes: visible.nodes.filter((n) => n.diff || ends.has(n.id)) });
    if (m.nodes > 0) lines.push("```mermaid", m.text, "```", "", ...(m.trimmed ? [`Diagram trimmed to ${m.nodes} boxes.`, ""] : []));
  }
  lines.push(
    ...section("Problems", flags.map((f) => `${f.severity}: ${f.files.slice(0, 5).map(codeSpan).join(", ")} (${f.kind})`)),
    ...section("Files added", diff.files.added.map((f) => codeSpan(f.path))),
    ...section("Files removed", diff.files.removed.map((f) => codeSpan(f.path))),
    ...section("Imports added", diff.edges.added.map((e) => `${codeSpan(e.from)} → ${codeSpan(e.to)}`)),
    ...section("Imports removed", diff.edges.removed.map((e) => `${codeSpan(e.from)} → ${codeSpan(e.to)}`)),
    ...section("Packages added", diff.packages.added.map((p) => codeSpan(p.name))),
  );
  return lines.join("\n").trimEnd();
}

