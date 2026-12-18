/** `repomind export` and `repomind diff` (RM-1306): the graph as data or a diagram, and structure diffs. */
import { writeFileSync } from "node:fs";
import path from "node:path";
import { formatGraphDiff, formatHealthFlags, healthFlags, type GraphDiff, type RepoGraph } from "@repomind/core";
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

export { codeSpan } from "@repomind/render";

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
  else if (options.format === "markdown") {
    const { renderDiffMarkdown } = await import("@repomind/render");
    out.line(renderDiffMarkdown(head, diff, flags, options.label));
  }
  else {
    if (flags.length) out.line(`${formatHealthFlags(flags, { max: 10 })}\n`);
    out.line(formatGraphDiff(diff, { maxLines: options.maxLines }));
  }
  return EXIT.ok;
}
