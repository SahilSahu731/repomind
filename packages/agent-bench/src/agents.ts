/**
 * Agents the harness can run. `claude` is the real one (Claude Code in headless mode). `oracle`
 * applies the task's reference solution and `none` changes nothing: `validate` uses both to prove
 * each hidden check fails before the change and passes after it.
 */
import path from "node:path";
import { run, sh, quote } from "./workspace";
import type { TaskSpec } from "./types";

export interface AgentRun {
  /** Raw transcript (stream-json lines for `claude`; empty for the others). */
  transcript: string;
  wallMs: number;
  timedOut: boolean;
  exitCode: number | null;
  /** Everything the agent printed (stdout and stderr), for debugging a run. */
  log?: string;
}

export interface AgentContext {
  task: TaskSpec;
  repoDir: string;
  prompt: string;
  /** MCP servers for this arm (empty for the baseline). */
  mcpServers: Record<string, unknown>;
  timeoutMs: number;
  onTranscript?: (chunk: string) => void;
}

export interface Agent {
  name: string;
  run(ctx: AgentContext): Promise<AgentRun>;
}

export interface ClaudeOptions {
  /** The `claude` executable. */
  bin: string;
  model: string;
  /** Stops a run that spends more than this (Claude Code's `--max-budget-usd`). */
  maxBudgetUsd: number;
}

export function claudeAgent(options: ClaudeOptions): Agent {
  return {
    name: `claude:${options.model}`,
    async run(ctx) {
      const args = [
        "-p",
        ctx.prompt,
        "--output-format",
        "stream-json",
        "--verbose",
        "--model",
        options.model,
        // The run copy is a throwaway checkout; the agent must work without anyone answering prompts.
        "--permission-mode",
        "bypassPermissions",
        // Project settings only: the runner's own plugins, hooks and CLAUDE.md don't leak in.
        "--setting-sources",
        "project",
        "--strict-mcp-config",
        "--mcp-config",
        JSON.stringify({ mcpServers: ctx.mcpServers }),
        "--no-session-persistence",
        "--max-budget-usd",
        String(options.maxBudgetUsd),
      ];
      const r = await run(options.bin, args, ctx.repoDir, {
        timeoutMs: ctx.timeoutMs,
        env: { DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" },
        ...(ctx.onTranscript ? { onStdout: ctx.onTranscript } : {}),
      });
      return { transcript: r.stdout, wallMs: r.ms, timedOut: r.timedOut, exitCode: r.code, log: r.output };
    },
  };
}

export const oracleAgent: Agent = {
  name: "oracle",
  async run(ctx) {
    const patch = path.join(ctx.task.dir, "solution.patch");
    // Solutions are written against the task's starting point (after setup.patch).
    const r = await sh(`git apply --whitespace=nowarn ${quote(patch)}`, ctx.repoDir);
    if (r.code !== 0) throw new Error(`solution.patch doesn't apply to ${ctx.task.repo}:\n${r.output}`);
    return { transcript: "", wallMs: r.ms, timedOut: false, exitCode: 0 };
  },
};

export const noneAgent: Agent = {
  name: "none",
  run: () => Promise.resolve({ transcript: "", wallMs: 0, timedOut: false, exitCode: 0 }),
};
