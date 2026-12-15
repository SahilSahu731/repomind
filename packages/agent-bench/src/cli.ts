/**
 * pnpm --filter @repomind/agent-bench bench <validate|run|report> [options]
 * See README.md.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { claudeAgent, noneAgent, oracleAgent } from "./agents";
import { buildReport, readResults, type Meta } from "./report";
import { runBench, validateTasks } from "./run";
import { loadTasks, type TaskSet } from "./tasks";
import { ARMS, type Arm } from "./types";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(PKG, "../..");

const USAGE = `Usage: pnpm --filter @repomind/agent-bench bench <command> [options]

Commands:
  validate             Check every task: its hidden test fails on the untouched repo and passes
                       with solution.patch applied (no agent, no API cost)
  run                  Run the agent on the tasks in each arm and write raw results and a report
  report <dir>         Rebuild report.md from a results folder

Options for run:
  --model <id>         Model for Claude Code (required)
  --claude <path>      The claude executable (default: claude on PATH)
  --arms <a,b>         Arms: ${ARMS.join(", ")} (default: baseline,repomind)
  --reps <n>           Runs per task and arm (default 3)
  --tasks <a,b>        Only these task ids (default: all)
  --budget-usd <x>     Stop any one run that spends more (default 3)
  --timeout-min <n>    Stop any one run after this long (default 20)
  --concurrency <n>    Runs at the same time (default 1)
  --out <dir>          Results folder (default: results/<date>-<model>)
  --keep               Keep each run's copy of the repository

Common:
  --work <dir>         Base checkouts and run copies (default: packages/agent-bench/.work)`;

function selectTasks(set: TaskSet, ids: string | undefined): TaskSet {
  if (!ids) return set;
  const want = new Set(ids.split(",").map((s) => s.trim()));
  const unknown = [...want].filter((id) => !set.tasks.some((t) => t.id === id));
  if (unknown.length) throw new Error(`unknown task: ${unknown.join(", ")}`);
  return { ...set, tasks: set.tasks.filter((t) => want.has(t.id)) };
}

function cliPath(): string {
  const require = createRequire(import.meta.url);
  const file = path.join(path.dirname(require.resolve("repomind/package.json")), "dist/cli.js");
  if (!existsSync(file)) throw new Error(`Build the CLI first (pnpm --filter repomind build): ${file} is missing`);
  return file;
}

function gitHead(): string | null {
  try {
    const sha = execFileSync("git", ["rev-parse", "--short=12", "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
    const dirty = execFileSync("git", ["status", "--porcelain", "--", "packages"], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
    return dirty ? `${sha} (with uncommitted changes)` : sha;
  } catch {
    return null;
  }
}

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      model: { type: "string" },
      claude: { type: "string" },
      arms: { type: "string" },
      reps: { type: "string" },
      tasks: { type: "string" },
      "budget-usd": { type: "string" },
      "timeout-min": { type: "string" },
      concurrency: { type: "string" },
      out: { type: "string" },
      work: { type: "string" },
      keep: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, arg] = positionals;
  if (values.help || !command) {
    process.stdout.write(`${USAGE}\n`);
    return command ? 0 : 2;
  }
  const workDir = path.resolve(values.work ?? path.join(PKG, ".work"));
  const log = (s: string) => console.error(s);

  if (command === "report") {
    if (!arg) throw new Error("report needs a results folder");
    const { meta, results } = readResults(path.resolve(arg));
    writeFileSync(path.join(path.resolve(arg), "report.md"), buildReport(meta, results));
    process.stdout.write(`Wrote ${path.join(arg, "report.md")} from ${results.length} runs.\n`);
    return 0;
  }

  const set = selectTasks(loadTasks(), values.tasks);
  if (command === "validate") {
    const out = path.join(workDir, "validate");
    const v = await validateTasks({ set, workDir, cliPath: cliPath(), out, none: noneAgent, oracle: oracleAgent, log });
    const bad = v.filter((x) => !x.failsBefore || !x.passesAfter || !x.buildOkAfter);
    process.stdout.write(`${v.length - bad.length}/${v.length} tasks valid${bad.length ? `; invalid: ${bad.map((x) => x.task).join(", ")}` : ""}.\n`);
    return bad.length ? 1 : 0;
  }

  if (command === "run") {
    if (!values.model) throw new Error("--model is required (the same model in every arm)");
    const arms = (values.arms ?? "baseline,repomind").split(",").map((s) => s.trim()) as Arm[];
    for (const a of arms) if (!(ARMS as readonly string[]).includes(a)) throw new Error(`unknown arm: ${a}`);
    const reps = Number(values.reps ?? 3);
    const bin = values.claude ?? "claude";
    const agentVersion = (() => {
      try {
        return execFileSync(bin, ["--version"], { encoding: "utf8" }).trim().split(" ")[0] ?? null;
      } catch {
        throw new Error(`Can't run ${bin}; pass --claude <path to the claude executable>`);
      }
    })();
    const day = new Date().toISOString().slice(0, 10);
    const out = path.resolve(values.out ?? path.join(PKG, "results", `${day}-${values.model.replace(/[^\w.-]/g, "_")}`));
    mkdirSync(out, { recursive: true });
    const metaFile = path.join(out, "meta.json");
    const agent = claudeAgent({ bin, model: values.model, maxBudgetUsd: Number(values["budget-usd"] ?? 3) });
    if (!existsSync(metaFile)) {
      const meta: Meta = { model: values.model, agent: agent.name, agentVersion, repomindCommit: gitHead(), startedAt: new Date().toISOString(), arms, reps };
      writeFileSync(metaFile, `${JSON.stringify(meta, null, 2)}\n`);
    }
    const results = await runBench({
      set,
      agent,
      arms,
      reps,
      out,
      workDir,
      cliPath: cliPath(),
      timeoutMs: Number(values["timeout-min"] ?? 20) * 60_000,
      concurrency: Number(values.concurrency ?? 1),
      keep: values.keep ?? false,
      log,
    });
    const all = readResults(out);
    writeFileSync(path.join(out, "report.md"), buildReport(all.meta, all.results));
    process.stdout.write(`${results.length} runs; report: ${path.join(out, "report.md")}\n`);
    return 0;
  }
  console.error(USAGE);
  return 2;
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  },
);
