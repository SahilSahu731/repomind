/**
 * Runs the benchmark: every task × arm × repetition in a fresh copy of the repository, then scores
 * it with the hidden check and the repository's build. Each run writes its own folder under
 * `<out>/runs/`; a run whose `result.json` exists is skipped, so an interrupted benchmark resumes.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Agent } from "./agents";
import { fullPrompt, type TaskSet } from "./tasks";
import { parseTranscript } from "./transcript";
import type { Arm, RunResult, TaskSpec, TranscriptMetrics } from "./types";
import { addCheckFiles, changedFiles, copyBase, diffPatch, prepareBase, setUpRun, sh } from "./workspace";

export interface BenchOptions {
  set: TaskSet;
  agent: Agent;
  arms: Arm[];
  reps: number;
  /** Results folder (raw runs and the report). */
  out: string;
  /** Base checkouts and run copies. */
  workDir: string;
  /** The built RepoMind CLI (`packages/cli/dist/cli.js`). */
  cliPath: string;
  timeoutMs: number;
  checkTimeoutMs?: number;
  concurrency?: number;
  /** Keep each run's copy of the repository (deleted after scoring by default). */
  keep?: boolean;
  log?: (line: string) => void;
}

export const runId = (task: string, arm: Arm, rep: number) => `${task}__${arm}__${rep}`;

/**
 * The run order: repetition by repetition, task by task, with the arm order rotating each time,
 * so neither arm always goes first (rate limits and caches warm up over a session).
 */
export function schedule(tasks: readonly TaskSpec[], arms: readonly Arm[], reps: number): Array<{ task: TaskSpec; arm: Arm; rep: number }> {
  const out: Array<{ task: TaskSpec; arm: Arm; rep: number }> = [];
  let turn = 0;
  for (let rep = 1; rep <= reps; rep++)
    for (const task of tasks) {
      for (let i = 0; i < arms.length; i++) out.push({ task, arm: arms[(i + turn) % arms.length]!, rep });
      turn++;
    }
  return out;
}

export async function runBench(o: BenchOptions): Promise<RunResult[]> {
  const log = o.log ?? (() => {});
  mkdirSync(path.join(o.out, "runs"), { recursive: true });
  const jobs = schedule(o.set.tasks, o.arms, o.reps);
  const results: RunResult[] = [];
  // Bases are prepared one at a time, before any run uses them.
  const bases = new Map<string, string>();
  for (const name of new Set(jobs.map((j) => j.task.repo))) bases.set(name, await prepareBase(o.set.repos.get(name)!, o.workDir, log));

  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++]!;
      const id = runId(job.task.id, job.arm, job.rep);
      const file = path.join(o.out, "runs", id, "result.json");
      if (existsSync(file)) {
        results.push(JSON.parse(readFileSync(file, "utf8")) as RunResult);
        continue;
      }
      log(`[${next}/${jobs.length}] ${id}`);
      const r = await runOne({ ...o, task: job.task, arm: job.arm, rep: job.rep, base: bases.get(job.task.repo)! });
      log(`  ${r.harnessError ? `harness error: ${r.harnessError.split("\n")[0]}` : `${r.success ? "pass" : "fail"}, build ${r.buildOk ? "ok" : "broken"}, ${r.metrics.tokens.total} tokens, ${Math.round(r.wallMs / 1000)} s`}`);
      results.push(r);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, o.concurrency ?? 1) }, worker));
  return results;
}

const EMPTY_METRICS: TranscriptMetrics = parseTranscript("", "/");

/** One run, start to finish; never throws (harness failures are recorded in the result). */
export async function runOne(
  o: Pick<BenchOptions, "agent" | "out" | "workDir" | "cliPath" | "timeoutMs" | "checkTimeoutMs" | "keep" | "set"> & {
    task: TaskSpec;
    arm: Arm;
    rep: number;
    base: string;
  },
): Promise<RunResult> {
  const id = runId(o.task.id, o.arm, o.rep);
  const runDir = path.join(o.out, "runs", id);
  const repoDir = path.join(o.workDir, "runs", id);
  mkdirSync(runDir, { recursive: true });
  const result: RunResult = {
    task: o.task.id,
    repo: o.task.repo,
    kind: o.task.kind,
    arm: o.arm,
    rep: o.rep,
    agent: o.agent.name,
    success: false,
    buildOk: false,
    filesChanged: [],
    wallMs: 0,
    timedOut: false,
    metrics: EMPTY_METRICS,
  };
  try {
    copyBase(o.base, repoDir);
    const mcpServers = await setUpRun(repoDir, o.task, o.arm, o.cliPath);
    const a = await o.agent.run({ task: o.task, repoDir, prompt: fullPrompt(o.task), mcpServers, timeoutMs: o.timeoutMs });
    writeFileSync(path.join(runDir, "transcript.jsonl"), a.transcript);
    if (a.log !== undefined) writeFileSync(path.join(runDir, "agent.log"), a.log);
    result.wallMs = a.wallMs;
    result.timedOut = a.timedOut;
    result.metrics = parseTranscript(a.transcript, repoDir);
    result.filesChanged = await changedFiles(repoDir);
    writeFileSync(path.join(runDir, "diff.patch"), await diffPatch(repoDir));

    const checkTimeoutMs = o.checkTimeoutMs ?? 10 * 60_000;
    const build = await sh(o.set.repos.get(o.task.repo)!.build, repoDir, { timeoutMs: checkTimeoutMs });
    writeFileSync(path.join(runDir, "build.log"), build.output);
    result.buildOk = build.code === 0;
    addCheckFiles(o.task, repoDir);
    const check = await sh(o.task.check.command, repoDir, { timeoutMs: checkTimeoutMs });
    writeFileSync(path.join(runDir, "check.log"), check.output);
    result.success = check.code === 0;
  } catch (e) {
    result.harnessError = e instanceof Error ? e.message : String(e);
  } finally {
    if (!o.keep) rmSync(repoDir, { recursive: true, force: true });
  }
  writeFileSync(path.join(runDir, "result.json"), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

export interface Validation {
  task: string;
  /** The check fails on the untouched repository (it must). */
  failsBefore: boolean;
  /** The check passes with solution.patch applied (it must). */
  passesAfter: boolean;
  buildOkAfter: boolean;
  error?: string;
}

/** Proves every task's check decides it: fails untouched, passes with the reference solution. */
export async function validateTasks(
  o: Pick<BenchOptions, "set" | "workDir" | "cliPath" | "checkTimeoutMs" | "log"> & { out: string; none: Agent; oracle: Agent },
): Promise<Validation[]> {
  const out: Validation[] = [];
  for (const task of o.set.tasks) {
    const base = await prepareBase(o.set.repos.get(task.repo)!, o.workDir, o.log);
    const common = { ...o, task, arm: "baseline" as const, rep: 0, base, timeoutMs: 60_000, keep: false };
    const before = await runOne({ ...common, agent: o.none, out: path.join(o.out, "none") });
    const after = await runOne({ ...common, agent: o.oracle, out: path.join(o.out, "oracle") });
    const v: Validation = {
      task: task.id,
      failsBefore: !before.harnessError && !before.success,
      passesAfter: !after.harnessError && after.success,
      buildOkAfter: after.buildOk,
    };
    const error = before.harnessError ?? after.harnessError;
    if (error) v.error = error;
    o.log?.(`${task.id}: ${v.failsBefore ? "fails before" : "PASSES BEFORE"}, ${v.passesAfter ? "passes after" : "FAILS AFTER"}${v.buildOkAfter ? "" : ", BUILD BROKEN after"}${error ? ` (${error.split("\n")[0]})` : ""}`);
    out.push(v);
  }
  return out;
}
