/** A public repository pinned to one commit, with the commands that set it up and judge it. */
export interface RepoSpec {
  name: string;
  url: string;
  /** Full commit SHA. */
  commit: string;
  /** Installs dependencies (run once per base checkout; scripts are not run). */
  install: string;
  /** Type-checks or builds; a failure after the agent's run counts as a build break. */
  build: string;
}

export const TASK_KINDS = ["bugfix", "feature", "refactor"] as const;
export type TaskKind = (typeof TASK_KINDS)[number];

/** One task: what the agent is asked, and the hidden test that decides success. */
export interface TaskSpec {
  id: string;
  repo: string;
  kind: TaskKind;
  title: string;
  /** The upstream commit the task comes from (its fix is reverted by `setup.patch`). */
  source?: string;
  /** Exactly what the agent is told (the same in every arm). */
  prompt: string;
  check: {
    /** Hidden files copied in after the agent finishes: path in the repo → file in the task folder. */
    files: Record<string, string>;
    /** Exits 0 when the task is done. */
    command: string;
  };
  /** Absolute path of the task's folder (set when loaded). */
  dir: string;
}

export const ARMS = ["baseline", "repomind", "repomind-hooks"] as const;
/**
 * baseline: the agent alone. repomind: `repomind init` (MCP server and CLAUDE.md instructions).
 * repomind-hooks: that plus `repomind hooks install`.
 */
export type Arm = (typeof ARMS)[number];

export interface Tokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** All four added up. */
  total: number;
}

/** What one agent transcript shows. */
export interface TranscriptMetrics {
  model: string | null;
  agentVersion: string | null;
  /** MCP servers the agent reported at start, with their status ("connected", "failed", …). */
  mcpServers: Array<{ name: string; status: string }>;
  turns: number;
  durationMs: number | null;
  costUsd: number | null;
  tokens: Tokens;
  /** Tool calls by tool name. */
  toolCalls: Record<string, number>;
  /** Distinct files the agent read, relative to the repository. */
  filesOpened: string[];
  /** Grep and Glob calls. */
  searches: number;
  /** RepoMind MCP calls by tool (`repomind_overview`, …). */
  repomindCalls: Record<string, number>;
  /** The agent ended with an error (or no result at all). */
  agentError: boolean;
  /** Why it ended, from the result line ("success", "error_max_turns", …), or "no-result". */
  stopReason: string;
}

export interface RunResult {
  task: string;
  repo: string;
  kind: TaskKind;
  arm: Arm;
  rep: number;
  agent: string;
  /** The hidden check passed. */
  success: boolean;
  /** The repository's build or type check passed after the agent's change. */
  buildOk: boolean;
  /** Files the agent changed, added or deleted. */
  filesChanged: string[];
  /** Wall-clock time of the agent process. */
  wallMs: number;
  timedOut: boolean;
  metrics: TranscriptMetrics;
  /** Set when the harness itself failed (setup, scoring); the run doesn't count. */
  harnessError?: string;
}
