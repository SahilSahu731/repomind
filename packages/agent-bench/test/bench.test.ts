import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { claudeAgent, noneAgent, oracleAgent } from "../src/agents";
import { buildReport, change, median, readResults, regressions } from "../src/report";
import { runBench, schedule, validateTasks } from "../src/run";
import { loadTasks } from "../src/tasks";
import { parseTranscript } from "../src/transcript";
import type { RunResult } from "../src/types";

const here = path.dirname(fileURLToPath(import.meta.url));
const CLI = path.resolve(here, "../../cli/dist/cli.js");
const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

function tmp(): string {
  const d = mkdtempSync(path.join(tmpdir(), "agent-bench-"));
  cleanups.push(() => rmSync(d, { recursive: true, force: true }));
  return d;
}

function write(root: string, rel: string, text: string): void {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" },
  }).trim();

/** A tiny upstream repository and a task set pointing at it. */
function fixture() {
  const upstream = tmp();
  write(upstream, "package.json", JSON.stringify({ name: "mini", type: "module", main: "src/index.js" }));
  write(upstream, "src/index.js", 'export { double } from "./math.js";\n');
  write(upstream, "src/math.js", "export const double = (n) => n * 2;\n");
  write(upstream, ".gitignore", "node_modules\n");
  git(upstream, "init", "-q", "-b", "main");
  git(upstream, "add", ".");
  git(upstream, "commit", "-q", "-m", "init");
  const commit = git(upstream, "rev-parse", "HEAD");
  git(upstream, "config", "uploadpack.allowAnySHA1InWant", "true");

  const tasks = tmp();
  write(tasks, "repos.json", JSON.stringify([{ name: "mini", url: upstream, commit, install: "true", build: "node --check src/math.js" }]));
  write(
    tasks,
    "add-sum/task.json",
    JSON.stringify({
      id: "add-sum",
      repo: "mini",
      kind: "feature",
      title: "Add sum",
      prompt: "Add a `sum(a, b)` export to src/math.js.",
      check: { files: { "test/hidden.mjs": "hidden.mjs" }, command: "node test/hidden.mjs" },
    }),
  );
  write(tasks, "add-sum/hidden.mjs", 'import { sum } from "../src/math.js";\nif (sum(2, 3) !== 5) process.exit(1);\n');
  write(
    tasks,
    "add-sum/solution.patch",
    `--- a/src/math.js
+++ b/src/math.js
@@ -1 +1,2 @@
 export const double = (n) => n * 2;
+export const sum = (a, b) => a + b;
`,
  );
  return { set: loadTasks(tasks), work: tmp(), out: tmp() };
}

describe("transcript", () => {
  it("counts tokens, tools, files read and RepoMind calls; falls back to per-message usage", () => {
    const lines = [
      { type: "system", subtype: "init", model: "m", claude_code_version: "2.1.0", mcp_servers: [{ name: "repomind", status: "connected" }] },
      { type: "assistant", message: { id: "a", usage: { input_tokens: 5, output_tokens: 1 }, content: [{ type: "tool_use", name: "Read", input: { file_path: "/r/src/a.ts" } }] } },
      { type: "assistant", message: { id: "a", usage: { input_tokens: 5, output_tokens: 3 }, content: [{ type: "tool_use", name: "mcp__repomind__repomind_find", input: {} }] } },
      { type: "assistant", message: { id: "b", usage: { input_tokens: 7, cache_read_input_tokens: 10 }, content: [{ type: "tool_use", name: "Read", input: { file_path: "/r/src/a.ts" } }, { type: "tool_use", name: "Grep", input: {} }] } },
    ].map((l) => JSON.stringify(l));
    const partial = parseTranscript(["not json", ...lines].join("\n"), "/r");
    expect(partial).toMatchObject({
      model: "m",
      agentVersion: "2.1.0",
      mcpServers: [{ name: "repomind", status: "connected" }],
      turns: 2,
      filesOpened: ["src/a.ts"],
      searches: 1,
      repomindCalls: { repomind_find: 1 },
      toolCalls: { Read: 2, Grep: 1, mcp__repomind__repomind_find: 1 },
      agentError: true,
      stopReason: "no-result",
    });
    expect(partial.tokens).toEqual({ input: 12, output: 3, cacheRead: 10, cacheWrite: 0, total: 25 });
    const done = parseTranscript(
      [...lines, JSON.stringify({ type: "result", subtype: "success", is_error: false, num_turns: 4, duration_ms: 9, total_cost_usd: 0.5, usage: { input_tokens: 100, output_tokens: 20 } })].join("\n"),
      "/r",
    );
    expect(done).toMatchObject({ turns: 4, durationMs: 9, costUsd: 0.5, agentError: false, stopReason: "success" });
    expect(done.tokens.total).toBe(120);
  });
});

describe("report", () => {
  const result = (task: string, arm: RunResult["arm"], rep: number, success: boolean, tokens: number, repomind = 0): RunResult => ({
    task,
    repo: "r",
    kind: "bugfix",
    arm,
    rep,
    agent: "claude:m",
    success,
    buildOk: true,
    filesChanged: [],
    wallMs: tokens,
    timedOut: false,
    metrics: { ...parseTranscript("", "/"), tokens: { input: tokens, output: 0, cacheRead: 0, cacheWrite: 0, total: tokens }, repomindCalls: repomind ? { repomind_overview: repomind } : {} },
  });

  it("medians, changes, and where RepoMind did worse", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNull();
    expect(change(100, 77)).toBe("−23%");
    expect(change(100, 130)).toBe("+30%");
    const rs = [
      result("a", "baseline", 1, true, 100),
      result("a", "repomind", 1, true, 80, 2),
      result("b", "baseline", 1, true, 100),
      result("b", "repomind", 1, false, 150),
    ];
    expect(regressions(rs, ["baseline", "repomind"])).toEqual([
      { task: "b", arm: "repomind", what: "passed 0/1 vs 1/1 without" },
      { task: "b", arm: "repomind", what: "+50% tokens" },
      { task: "b", arm: "repomind", what: "+50% time" },
      { task: "b", arm: "repomind", what: "never called a RepoMind tool" },
    ]);
    const report = buildReport(null, rs);
    expect(report).toContain("| a | bugfix | 1/1 → 1/1 | −20% |");
    expect(report).toContain("| **Median per task** | | | **+15%** |");
    // Same input, same report (no clock, no ordering by arrival).
    expect(buildReport(null, [...rs].reverse())).toBe(report);
  });

  it("schedules arms in rotating order", () => {
    const tasks = loadTasksStub(["t1", "t2"]);
    expect(schedule(tasks, ["baseline", "repomind"], 2).map((j) => `${j.task.id}:${j.arm}:${j.rep}`)).toEqual([
      "t1:baseline:1",
      "t1:repomind:1",
      "t2:repomind:1",
      "t2:baseline:1",
      "t1:baseline:2",
      "t1:repomind:2",
      "t2:repomind:2",
      "t2:baseline:2",
    ]);
  });
});

function loadTasksStub(ids: string[]) {
  return ids.map((id) => ({ id, repo: "r", kind: "bugfix" as const, title: id, prompt: id, check: { files: {}, command: "true" }, dir: "/" }));
}

describe("end to end (fixture repository, fake agent)", () => {
  it("validates a task: the check fails untouched and passes with the solution", async () => {
    const { set, work } = fixture();
    const v = await validateTasks({ set, workDir: work, cliPath: CLI, out: path.join(work, "v"), none: noneAgent, oracle: oracleAgent });
    expect(v).toEqual([{ task: "add-sum", failsBefore: true, passesAfter: true, buildOkAfter: true }]);
  });

  it("runs both arms, scores them, resumes, and writes a reproducible report", async () => {
    const { set, work, out } = fixture();
    const agent = claudeAgent({ bin: path.join(here, "fixtures/fake-claude.mjs"), model: "test-model", maxBudgetUsd: 1 });
    const opts = { set, agent, arms: ["baseline", "repomind"] as const, reps: 1, out, workDir: work, cliPath: CLI, timeoutMs: 30_000 };
    const results = await runBench({ ...opts, arms: [...opts.arms] });
    expect(results.map((r) => [r.arm, r.success, r.buildOk, r.harnessError]).sort()).toEqual([
      ["baseline", true, true, undefined],
      ["repomind", true, true, undefined],
    ]);
    const withRm = results.find((r) => r.arm === "repomind")!;
    expect(withRm.metrics.mcpServers).toEqual([{ name: "repomind", status: "connected" }]);
    expect(withRm.metrics.repomindCalls).toEqual({ repomind_overview: 1 });
    expect(withRm.metrics.filesOpened).toEqual(["src/math.js"]);
    // The arm's setup (CLAUDE.md, .mcp.json) is committed before the agent runs: only its own edit shows.
    expect(withRm.filesChanged).toEqual(["src/math.js"]);
    const base = results.find((r) => r.arm === "baseline")!;
    expect(base.metrics.filesOpened).toEqual(["src/index.js", "src/math.js"]);
    expect(base.metrics.tokens.total).toBe(530);
    expect(readFileSync(path.join(out, "runs/add-sum__repomind__1/diff.patch"), "utf8")).toContain("+export const sum");

    // Run copies are deleted after scoring; rerunning skips finished runs.
    const again = await runBench({ ...opts, arms: [...opts.arms], agent: { name: "unused", run: () => Promise.reject(new Error("should not run")) } });
    expect(again).toHaveLength(2);

    const { results: read } = readResults(out);
    const report = buildReport(null, read);
    expect(report).toContain("| baseline | 1/1 (100%) | 0 | 0 | 530 | $0.20 |");
    expect(report).toContain("| repomind_overview | 1 | 1 |");
    expect(buildReport(null, readResults(out).results)).toBe(report);
  });

  it("counts a build break", async () => {
    const { set, work, out } = fixture();
    process.env.FAKE_BREAK = "1";
    try {
      const agent = claudeAgent({ bin: path.join(here, "fixtures/fake-claude.mjs"), model: "m", maxBudgetUsd: 1 });
      const [r] = await runBench({ set, agent, arms: ["baseline"], reps: 1, out, workDir: work, cliPath: CLI, timeoutMs: 30_000 });
      expect(r).toMatchObject({ success: false, buildOk: false });
    } finally {
      delete process.env.FAKE_BREAK;
    }
  });
});
