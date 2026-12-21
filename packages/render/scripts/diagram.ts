/**
 * `pnpm --filter @repomind/render diagram <graph.json> [--svg out.svg] [--png out.png] [--theme light|dark|auto] [--items 40]`
 * Draws the folder-level diagram of a graph file. `pnpm analyze --svg` calls this.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { validateGraph } from "@repomind/core";
import { renderDiagramSvg } from "../src/index";
import { renderPng } from "../src/png";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    svg: { type: "string" },
    png: { type: "string" },
    theme: { type: "string", default: "light" },
    items: { type: "string", default: "40" },
  },
});

async function main(): Promise<void> {
  const cwd = process.env.INIT_CWD ?? process.cwd();
  const input = positionals[0];
  if (!input || (!values.svg && !values.png))
    throw new Error("Usage: diagram <graph.json> [--svg out.svg] [--png out.png] [--theme light|dark|auto]");
  const theme = values.theme as "light" | "dark" | "auto";
  if (!["light", "dark", "auto"].includes(theme)) throw new Error("--theme must be light, dark, or auto");
  const graph = validateGraph(JSON.parse(readFileSync(path.resolve(cwd, input), "utf8")));
  const sha = graph.source.commitSha?.slice(0, 7);
  const name = graph.source.owner ? `${graph.source.owner}/${graph.source.repo}` : path.basename(path.dirname(path.resolve(cwd, input)));
  const start = performance.now();
  const svg = await renderDiagramSvg(graph, {
    theme,
    items: Number(values.items),
    title: `Architecture map of ${name}`,
    footer: ["repomind.dev", name, sha].filter(Boolean).join(" · "),
  });
  const ms = Math.round(performance.now() - start);
  if (values.svg) {
    writeFileSync(path.resolve(cwd, values.svg), svg);
    process.stdout.write(`Wrote ${path.resolve(cwd, values.svg)} (${Math.round(svg.length / 1024)} KB, ${ms} ms)\n`);
  }
  if (values.png) {
    writeFileSync(path.resolve(cwd, values.png), renderPng(svg, { width: 1600 }));
    process.stdout.write(`Wrote ${path.resolve(cwd, values.png)}\n`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
