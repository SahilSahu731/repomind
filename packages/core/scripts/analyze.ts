/**
 * `pnpm analyze <path> [--out graph.json] [--github owner/repo[@ref]] [--hosted] [--svg out.svg] [--png out.png] [--theme light|dark|auto]`
 * Prints a summary and writes graph.json (RM-0213). `--svg`/`--png` also draw the folder-level
 * diagram (RM-0303) through `@repomind/render`, run as a separate command because the engine
 * never imports other workspace packages (03 §4 rule 3).
 */
import { spawnSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { analyze, createIndex, hotspots, serializeGraph, validateGraph } from "../src/index";
import { downloadTarball, resolveRef, tempDir } from "./github";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    out: { type: "string", default: "graph.json" },
    github: { type: "string" },
    hosted: { type: "boolean", default: false },
    concurrency: { type: "string" },
    svg: { type: "string" },
    png: { type: "string" },
    theme: { type: "string", default: "light" },
  },
});

async function main(): Promise<void> {
  let root = positionals[0] ? path.resolve(process.cwd(), positionals[0]) : undefined;
  let source: { owner: string; repo: string; ref: string; commitSha: string } | undefined;
  let cleanup = (): void => undefined;
  // pnpm runs package scripts from the package folder; resolve --out against where the user ran it.
  const cwd = process.env.INIT_CWD ?? process.cwd();
  if (positionals[0]) root = path.resolve(cwd, positionals[0]);
  if (values.github) {
    const m = /^([\w.-]+)\/([\w.-]+)(?:@(.+))?$/.exec(values.github);
    if (!m) throw new Error("--github expects owner/repo or owner/repo@ref");
    const [, owner, repo, ref] = m as unknown as [string, string, string, string | undefined];
    const resolved = await resolveRef(owner, repo, ref);
    process.stderr.write(`Downloading ${owner}/${repo}@${resolved.ref} (${resolved.sha.slice(0, 7)})…\n`);
    const dir = tempDir("repomind-analyze-");
    cleanup = () => rmSync(dir, { recursive: true, force: true });
    root = await downloadTarball(owner, repo, resolved.sha, dir);
    source = { owner, repo, ref: resolved.ref, commitSha: resolved.sha };
  }
  if (!root) throw new Error("Usage: pnpm analyze <path> [--out graph.json] [--github owner/repo[@ref]]");

  try {
    const { graph, timings, configDiagnostics } = await analyze({
      root,
      mode: values.hosted ? "hosted" : "local",
      // A downloaded tarball has only tracked files: .gitignore doesn't apply.
      ...(values.github ? { respectGitignore: false } : {}),
      ...(source ? { source } : {}),
      ...(values.concurrency ? { concurrency: Number(values.concurrency) } : {}),
    });
    validateGraph(graph);
    const out = path.resolve(cwd, values.out!);
    writeFileSync(out, serializeGraph(graph));

    const s = graph.summary;
    const ix = createIndex(graph);
    const lines = [
      `RepoMind analysis of ${source ? `${source.owner}/${source.repo}@${source.ref}` : root}`,
      `  files ${s.files} (source ${s.sourceFiles}) · edges ${s.edges} · packages ${s.packages} · loc ${s.loc}${s.truncated ? " · TRUNCATED" : ""}`,
      `  languages ${Object.entries(s.languages)
        .map(([k, v]) => `${k} ${v}`)
        .join(", ")} · frameworks ${s.frameworks.join(", ") || "none"}`,
      `  workspaces ${graph.workspaces.length} · entry points ${s.entryPoints} · cycles ${s.cycles}`,
      `  time ${Object.entries(timings)
        .map(([k, v]) => `${k} ${Math.round(v)} ms`)
        .join(", ")}`,
      "",
      "Top hotspots (fan-in):",
      ...hotspots(ix, 10).map((h) => `  ${String(h.fanIn).padStart(5)}  ${graph.files[h.file]!.path}`),
      "",
      `Entry points (first ${Math.min(10, graph.entryPoints.length)} of ${graph.entryPoints.length}):`,
      ...graph.entryPoints
        .slice(0, 10)
        .map((e) => `  ${graph.files[e.file]!.path}  (${e.reasons.join(", ")})`),
      "",
      `Cycles (first ${Math.min(5, graph.cycles.length)} of ${graph.cycles.length}):`,
      ...graph.cycles.slice(0, 5).map(
        (c) =>
          `  ${c.length} files: ${c
            .slice(0, 4)
            .map((i) => graph.files[i]!.path)
            .join(" → ")}${c.length > 4 ? " → …" : ""}`,
      ),
      "",
      "Diagnostics:",
      ...(Object.keys(graph.diagnostics.totals).length === 0
        ? ["  none"]
        : Object.entries(graph.diagnostics.totals).map(([k, v]) => `  ${k}: ${v}`)),
      ...configDiagnostics.map((d) => `  .repomind.yml${d.line ? `:${d.line}` : ""}: ${d.message}`),
      "",
      `Wrote ${out}`,
    ];
    process.stdout.write(`${lines.join("\n")}\n`);
    if (values.svg || values.png) {
      const args = ["--filter", "@repomind/render", "--silent", "diagram", out, "--theme", values.theme!];
      if (values.svg) args.push("--svg", path.resolve(cwd, values.svg));
      if (values.png) args.push("--png", path.resolve(cwd, values.png));
      const drawn = spawnSync("pnpm", args, { stdio: "inherit" });
      if (drawn.status !== 0) throw new Error("Drawing the diagram failed (see above)");
    }
  } finally {
    cleanup();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
