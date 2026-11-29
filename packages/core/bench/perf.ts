/**
 * Performance benchmark (RM-0212, 06 §10): analysis time per step and peak RSS
 * on three sizes of real repositories. Each run is a fresh child process so
 * peak memory is measured cleanly.
 *
 *   pnpm bench:perf [--size small|medium|large] [--check] [--update-baseline]
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { downloadTarball } from "../scripts/github";

const here = path.dirname(fileURLToPath(import.meta.url));
const CACHE = process.env.REPOMIND_BENCH_CACHE ?? path.join(homedir(), ".cache", "repomind-bench");

/** About 1k, 5k, and 20k source files, taken from the accuracy list. */
export const PERF_CASES = {
  small: { owner: "trpc", repo: "trpc" },
  medium: {
    owner: "microsoft",
    repo: "vscode",
    exclude: ["extensions/**", "test/**", "build/**", "scripts/**", "cli/**"],
  },
  large: { owner: "vercel", repo: "next.js" },
} as const;

interface PerfResult {
  size: string;
  repo: string;
  sourceFiles: number;
  files: number;
  totalMs: number;
  timings: Record<string, number>;
  peakRssMb: number;
}

const CHILD = `
import { analyze } from "${path.join(here, "..", "src", "index.ts").replaceAll("\\\\", "/")}";
// With \`node -e\`, extra arguments start at argv[1].
const [root, exclude, concurrency] = process.argv.slice(1);
const start = performance.now();
const { graph, timings } = await analyze({ root, mode: "hosted", limits: { maxFiles: 500000, maxSourceFiles: 200000, timeoutMs: 0 }, concurrency: Number(concurrency), ...(exclude ? { config: { analysis: { exclude: JSON.parse(exclude) } } } : {}) });
const totalMs = performance.now() - start;
process.stdout.write(JSON.stringify({ totalMs, timings, files: graph.summary.files, sourceFiles: graph.summary.sourceFiles, peakRssMb: process.resourceUsage().maxRSS / 1024 }));
`;

async function runCase(size: keyof typeof PERF_CASES, concurrency: number): Promise<PerfResult> {
  const c = PERF_CASES[size];
  const repos = (
    JSON.parse(readFileSync(path.join(here, "repos.json"), "utf8")) as {
      repos: Array<{ owner: string; repo: string; sha: string }>;
    }
  ).repos;
  const pinned = repos.find((r) => r.owner === c.owner && r.repo === c.repo)!;
  const root = await downloadTarball(
    c.owner,
    c.repo,
    pinned.sha,
    path.join(CACHE, `${c.owner}__${c.repo}__${pinned.sha.slice(0, 12)}`),
  );
  const exclude = "exclude" in c ? JSON.stringify(c.exclude) : "";
  const out = execFileSync(
    process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", CHILD, root, exclude, String(concurrency)],
    { encoding: "utf8", maxBuffer: 1 << 24 },
  );
  const r = JSON.parse(out) as Omit<PerfResult, "size" | "repo">;
  return { size, repo: `${c.owner}/${c.repo}`, ...r };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      size: { type: "string" },
      check: { type: "boolean" },
      "update-baseline": { type: "boolean" },
      concurrency: { type: "string", default: "2" },
    },
  });
  const sizes = (values.size ? values.size.split(",") : Object.keys(PERF_CASES)) as Array<
    keyof typeof PERF_CASES
  >;
  const results: PerfResult[] = [];
  for (const size of sizes) {
    const r = await runCase(size, Number(values.concurrency));
    results.push(r);
    process.stdout.write(
      `${size.padEnd(6)} ${r.repo.padEnd(18)} ${String(r.sourceFiles).padStart(6)} source files  ${(r.totalMs / 1000).toFixed(2)} s  peak ${Math.round(r.peakRssMb)} MB  (${Object.entries(
        r.timings,
      )
        .map(([k, v]) => `${k} ${Math.round(v)}`)
        .join(", ")} ms)\n`,
    );
  }
  const baselinePath = path.join(here, "perf-baseline.json");
  if (values["update-baseline"])
    writeFileSync(
      baselinePath,
      `${JSON.stringify({ concurrency: Number(values.concurrency), results }, null, 2)}\n`,
    );
  if (values.check && existsSync(baselinePath)) {
    const baseline = JSON.parse(readFileSync(baselinePath, "utf8")) as { results: PerfResult[] };
    for (const r of results) {
      const b = baseline.results.find((x) => x.size === r.size);
      if (b && r.totalMs > b.totalMs * 1.2) {
        process.stderr.write(
          `${r.size}: ${Math.round(r.totalMs)} ms is more than 20% slower than the baseline ${Math.round(b.totalMs)} ms\n`,
        );
        process.exitCode = 1;
      }
    }
  }
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
