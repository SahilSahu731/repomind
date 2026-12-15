/** `repomind export` and `repomind diff` (RM-1306): the graph as data or a diagram, and structure diffs. */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { formatGraphDiff, formatHealthFlags, healthFlags, type GraphDiff, type HealthFlag, type RepoGraph } from "@repomind/core";
import type { HideOptions, ViewState } from "@repomind/layout";
import { EXIT, UsageError, type Output } from "./output";

export const EXPORT_FORMATS = ["json", "mermaid", "svg", "png", "dot"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export const THEMES = ["light", "dark", "auto"] as const;

const HIDE_NAMES: Record<string, keyof HideOptions> = {
  tests: "tests",
  stories: "stories",
  config: "config",
  types: "types",
  generated: "generated",
  assets: "assets",
  packages: "packages",
  "type-only": "typeOnlyEdges",
};

/** `--hide tests,packages` as view options: exactly what is listed is hidden ("none" hides nothing). */
export function parseHide(list: string): Required<HideOptions> {
  const hide = Object.fromEntries(Object.values(HIDE_NAMES).map((k) => [k, false])) as unknown as Required<HideOptions>;
  for (const name of list.split(",").map((s) => s.trim()).filter(Boolean)) {
    if (name === "none") continue;
    const key = HIDE_NAMES[name];
    if (!key) throw new UsageError(`--hide knows ${Object.keys(HIDE_NAMES).join(", ")} and none; not "${name}"`);
    hide[key] = true;
  }
  return hide;
}

export interface ExportOptions {
  format: ExportFormat;
  out?: string;
  depth?: number;
  focus?: string;
  hide: Required<HideOptions>;
  theme: (typeof THEMES)[number];
  items: number;
}

export async function exportGraph(root: string, graph: RepoGraph, options: ExportOptions, out: Output): Promise<number> {
  if (options.format === "png" && !options.out) throw new UsageError("--format png needs --out <file>");
  if (options.depth !== undefined && !options.focus) throw new UsageError("--depth needs --focus <path>");
  const focus = options.focus?.replace(/^\.\//, "").replace(/\/$/, "");
  if (focus !== undefined && !graph.files.some((f) => f.path === focus || f.path.startsWith(`${focus}/`)))
    throw new UsageError(`--focus: no file or folder "${focus}" in the graph`);

  // Loaded on demand: the layout engine is large, and the other commands start without it.
  const render = await import("@repomind/render");
  let content: string | Buffer;
  if (options.format === "json") content = render.exportJson(graph);
  else {
    const view: ViewState = {
      hide: options.hide,
      initialItems: options.items,
      ...(focus !== undefined ? { focus, depth: options.depth ?? 1 } : {}),
    };
    if (options.format === "svg" || options.format === "png") {
      const name = path.basename(root);
      const svg = await render.renderDiagramSvg(graph, { view, items: options.items, theme: options.theme, title: `Architecture map of ${name}`, footer: name });
      content = options.format === "svg" ? svg : (await import("@repomind/render/png")).renderPng(svg, { width: 1600 });
    } else {
      const { aggregate } = await import("@repomind/layout");
      const visible = aggregate(graph, view);
      if (options.format === "dot") content = render.renderDot(visible);
      else {
        const m = render.renderMermaid(visible, { maxNodes: options.items });
        if (m.trimmed) out.note(`Diagram trimmed to ${m.nodes} boxes (raise --items to show more).`);
        content = m.text;
      }
    }
  }
  if (options.out) {
    const file = path.resolve(options.out);
    writeFileSync(file, typeof content === "string" && !content.endsWith("\n") ? `${content}\n` : content);
    out.note(`Wrote ${file}`);
  } else out.line(String(content).replace(/\n$/, ""));
  return EXIT.ok;
}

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

/** The diff as GitHub Markdown: a summary, a Mermaid diagram of what changed, problems, then the lists. */
export async function diffMarkdown(head: RepoGraph, diff: GraphDiff, flags: HealthFlag[], label: string): Promise<string> {
  const lines = [`### Structure changes since ${codeSpan(label)}`, "", formatGraphDiff(diff, { maxLines: 3 }).split("\n")[0]!, ""];
  if (diff.files.added.length + diff.files.removed.length + diff.edges.added.length + diff.edges.removed.length > 0) {
    const { aggregate, toLayoutDiff } = await import("@repomind/layout");
    const { renderMermaid } = await import("@repomind/render");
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

export const DIFF_FORMATS = ["text", "markdown", "json"] as const;

export async function printDiff(
  base: RepoGraph,
  head: RepoGraph,
  diff: GraphDiff,
  options: { label: string; format: (typeof DIFF_FORMATS)[number]; maxLines: number },
  out: Output,
): Promise<number> {
  const flags = healthFlags(base, head, { diff });
  if (options.format === "json") out.line(JSON.stringify({ base: options.label, flags, diff }, null, 2));
  else if (options.format === "markdown") out.line(await diffMarkdown(head, diff, flags, options.label));
  else {
    if (flags.length) out.line(`${formatHealthFlags(flags, { max: 10 })}\n`);
    out.line(formatGraphDiff(diff, { maxLines: options.maxLines }));
  }
  return EXIT.ok;
}
