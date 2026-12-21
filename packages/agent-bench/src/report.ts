/**
 * The report: built only from the runs' `result.json` files and `meta.json`, with no clock or
 * randomness, so the same raw results always give the same report.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { ARMS, type Arm, type RunResult } from "./types";

export interface Meta {
  model: string;
  agent: string;
  agentVersion: string | null;
  repomindCommit: string | null;
  startedAt: string;
  arms: Arm[];
  reps: number;
}

export function readResults(out: string): { meta: Meta | null; results: RunResult[] } {
  const metaFile = path.join(out, "meta.json");
  const meta = existsSync(metaFile) ? (JSON.parse(readFileSync(metaFile, "utf8")) as Meta) : null;
  const runs = path.join(out, "runs");
  const results: RunResult[] = [];
  if (existsSync(runs))
    for (const id of readdirSync(runs).sort()) {
      const f = path.join(runs, id, "result.json");
      if (existsSync(f)) results.push(JSON.parse(readFileSync(f, "utf8")) as RunResult);
    }
  return { meta, results };
}

export function median(xs: readonly number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

interface ArmStats {
  runs: number;
  passed: number;
  buildBreaks: number;
  timeouts: number;
  medianTokens: number | null;
  medianCost: number | null;
  medianSeconds: number | null;
  medianFilesOpened: number | null;
  medianSearches: number | null;
  /** Runs that called at least one RepoMind tool. */
  usedRepomind: number;
}

export function armStats(rs: readonly RunResult[]): ArmStats {
  const costs = rs.map((r) => r.metrics.costUsd).filter((c): c is number => c !== null);
  return {
    runs: rs.length,
    passed: rs.filter((r) => r.success).length,
    buildBreaks: rs.filter((r) => !r.buildOk).length,
    timeouts: rs.filter((r) => r.timedOut).length,
    medianTokens: median(rs.map((r) => r.metrics.tokens.total)),
    medianCost: median(costs),
    medianSeconds: median(rs.map((r) => r.wallMs / 1000)),
    medianFilesOpened: median(rs.map((r) => r.metrics.filesOpened.length)),
    medianSearches: median(rs.map((r) => r.metrics.searches)),
    usedRepomind: rs.filter((r) => Object.keys(r.metrics.repomindCalls).length > 0).length,
  };
}

const int = (n: number | null) => (n === null ? "–" : Math.round(n).toLocaleString("en-US"));
const usd = (n: number | null) => (n === null ? "–" : `$${n.toFixed(2)}`);
const pct = (k: number, n: number) => (n === 0 ? "–" : `${k}/${n} (${Math.round((100 * k) / n)}%)`);
/** Relative change from a to b ("−23%"), or "–". */
export function change(a: number | null, b: number | null): string {
  if (a === null || b === null || a === 0) return "–";
  const d = Math.round(((b - a) / a) * 100);
  return d === 0 ? "0%" : `${d > 0 ? "+" : "−"}${Math.abs(d)}%`;
}

/** A finding where the RepoMind arm did worse than the baseline on a task. */
export interface Regression {
  task: string;
  arm: Arm;
  what: string;
}

/** Tasks where an arm passed fewer runs, or needed ≥ 10% more tokens or time, than the baseline. */
export function regressions(results: readonly RunResult[], arms: readonly Arm[]): Regression[] {
  const out: Regression[] = [];
  const tasks = [...new Set(results.map((r) => r.task))].sort();
  for (const task of tasks) {
    const base = armStats(results.filter((r) => r.task === task && r.arm === "baseline" && !r.harnessError));
    if (base.runs === 0) continue;
    for (const arm of arms.filter((a) => a !== "baseline")) {
      const s = armStats(results.filter((r) => r.task === task && r.arm === arm && !r.harnessError));
      if (s.runs === 0) continue;
      if (s.passed / s.runs < base.passed / base.runs)
        out.push({ task, arm, what: `passed ${s.passed}/${s.runs} vs ${base.passed}/${base.runs} without` });
      if (base.medianTokens && s.medianTokens && s.medianTokens > base.medianTokens * 1.1)
        out.push({ task, arm, what: `${change(base.medianTokens, s.medianTokens)} tokens` });
      if (base.medianSeconds && s.medianSeconds && s.medianSeconds > base.medianSeconds * 1.1)
        out.push({ task, arm, what: `${change(base.medianSeconds, s.medianSeconds)} time` });
      if (s.usedRepomind === 0) out.push({ task, arm, what: "never called a RepoMind tool" });
    }
  }
  return out;
}

export function buildReport(meta: Meta | null, all: readonly RunResult[]): string {
  const failed = all.filter((r) => r.harnessError);
  const results = all.filter((r) => !r.harnessError);
  const arms: Arm[] = meta?.arms ?? ARMS.filter((a) => results.some((r) => r.arm === a));
  const tasks = [...new Set(results.map((r) => r.task))].sort();
  const lines: string[] = ["# RepoMind agent benchmark", ""];
  if (meta)
    lines.push(
      `Agent: ${meta.agent}${meta.agentVersion ? ` (Claude Code ${meta.agentVersion})` : ""}. Model: ${meta.model}. ` +
        `RepoMind: ${meta.repomindCommit ?? "unknown build"}. Started ${meta.startedAt}. ${meta.reps} runs per task and arm.`,
      "",
    );
  lines.push(
    `${tasks.length} tasks, ${results.length} scored runs${failed.length ? `, ${failed.length} runs not scored (harness errors, listed at the end)` : ""}. ` +
      "A run passes when the task's hidden test passes. Tokens are input, output and cache reads and writes added up; " +
      "files opened counts distinct files the agent read with its Read tool.",
    "",
    "## Overall",
    "",
    "| Arm | Passed | Build breaks | Timeouts | Median tokens | Median cost | Median time (s) | Median files opened | Median searches | Used RepoMind |",
    "|---|---|---|---|---|---|---|---|---|---|",
  );
  for (const arm of arms) {
    const s = armStats(results.filter((r) => r.arm === arm));
    lines.push(
      `| ${arm} | ${pct(s.passed, s.runs)} | ${s.buildBreaks} | ${s.timeouts} | ${int(s.medianTokens)} | ${usd(s.medianCost)} | ${int(s.medianSeconds)} | ${int(s.medianFilesOpened)} | ${int(s.medianSearches)} | ${arm === "baseline" ? "–" : pct(s.usedRepomind, s.runs)} |`,
    );
  }

  // Paired by task: medians per task, then the median of the per-task changes (each task counts once).
  const others = arms.filter((a) => a !== "baseline");
  if (arms.includes("baseline") && others.length) {
    lines.push("", "## Change against the baseline, task by task", "");
    lines.push(
      "Each task's median in the arm against its median without RepoMind; the summary row is the median of those per-task changes, so a few long tasks can't dominate it.",
      "",
    );
    for (const arm of others) {
      lines.push(`### ${arm}`, "", "| Task | Kind | Passed (without → with) | Tokens | Time | Files opened |", "|---|---|---|---|---|---|");
      const deltas = { tokens: [] as number[], time: [] as number[], files: [] as number[] };
      for (const task of tasks) {
        const b = armStats(results.filter((r) => r.task === task && r.arm === "baseline"));
        const w = armStats(results.filter((r) => r.task === task && r.arm === arm));
        if (!b.runs || !w.runs) continue;
        const kind = results.find((r) => r.task === task)!.kind;
        lines.push(
          `| ${task} | ${kind} | ${b.passed}/${b.runs} → ${w.passed}/${w.runs} | ${change(b.medianTokens, w.medianTokens)} | ${change(b.medianSeconds, w.medianSeconds)} | ${change(b.medianFilesOpened, w.medianFilesOpened)} |`,
        );
        const rel = (x: number | null, y: number | null) => (x && y !== null ? (y - x) / x : null);
        for (const [k, v] of [
          ["tokens", rel(b.medianTokens, w.medianTokens)],
          ["time", rel(b.medianSeconds, w.medianSeconds)],
          ["files", rel(b.medianFilesOpened, w.medianFilesOpened)],
        ] as const)
          if (v !== null) deltas[k].push(v);
      }
      const m = (xs: number[]) => (xs.length ? change(1, 1 + median(xs)!) : "–");
      lines.push(`| **Median per task** | | | **${m(deltas.tokens)}** | **${m(deltas.time)}** | **${m(deltas.files)}** |`, "");
    }

    lines.push("## By kind of task", "", `| Kind | ${arms.map((a) => `${a} passed`).join(" | ")} |`, `|---|${arms.map(() => "---").join("|")}|`);
    for (const kind of [...new Set(results.map((r) => r.kind))].sort())
      lines.push(`| ${kind} | ${arms.map((a) => { const s = armStats(results.filter((r) => r.kind === kind && r.arm === a)); return pct(s.passed, s.runs); }).join(" | ")} |`);
    lines.push("");

    lines.push("## Where RepoMind didn't help", "");
    const regs = regressions(results, arms);
    if (regs.length === 0) lines.push("No task where an arm with RepoMind did worse than the baseline.");
    else for (const r of regs) lines.push(`- ${r.task} (${r.arm}): ${r.what}`);
    lines.push("");

    lines.push("## RepoMind tool calls", "", "| Tool | Calls | Runs using it |", "|---|---|---|");
    const calls = new Map<string, { calls: number; runs: number }>();
    for (const r of results)
      for (const [tool, n] of Object.entries(r.metrics.repomindCalls)) {
        const c = calls.get(tool) ?? { calls: 0, runs: 0 };
        c.calls += n;
        c.runs++;
        calls.set(tool, c);
      }
    for (const [tool, c] of [...calls].sort((a, b) => b[1].calls - a[1].calls || a[0].localeCompare(b[0])))
      lines.push(`| ${tool} | ${c.calls} | ${c.runs} |`);
    if (calls.size === 0) lines.push("| (none) | 0 | 0 |");
    lines.push("");
  }

  lines.push("## Every run", "", "| Run | Passed | Build | Tokens | Cost | Time (s) | Files opened | RepoMind calls | Stop |", "|---|---|---|---|---|---|---|---|---|");
  for (const r of [...results].sort((a, b) => a.task.localeCompare(b.task) || a.arm.localeCompare(b.arm) || a.rep - b.rep)) {
    const rm = Object.values(r.metrics.repomindCalls).reduce((a, b) => a + b, 0);
    lines.push(
      `| ${r.task} · ${r.arm} · ${r.rep} | ${r.success ? "yes" : "no"} | ${r.buildOk ? "ok" : "broken"} | ${int(r.metrics.tokens.total)} | ${usd(r.metrics.costUsd)} | ${int(r.wallMs / 1000)} | ${r.metrics.filesOpened.length} | ${rm} | ${r.timedOut ? "timeout" : r.metrics.stopReason} |`,
    );
  }
  if (failed.length) {
    lines.push("", "## Runs not scored", "");
    for (const r of failed) lines.push(`- ${r.task} · ${r.arm} · ${r.rep}: ${(r.harnessError ?? "").split("\n")[0]}`);
  }
  return `${lines.join("\n")}\n`;
}
