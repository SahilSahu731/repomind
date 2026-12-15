/**
 * Checkouts: one installed base per repository (cloned at its pinned commit), and a fresh copy of
 * it for every run, committed after the arm's setup so the agent's diff is exactly its own work.
 */
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Arm, RepoSpec, TaskSpec } from "./types";

export interface ShellResult {
  code: number | null;
  /** stdout and stderr together. */
  output: string;
  stdout: string;
  ms: number;
  timedOut: boolean;
}

/** Runs a shell command; stdout and stderr together, killed (with its children) after `timeoutMs`. */
export function sh(
  command: string,
  cwd: string,
  options: { timeoutMs?: number; env?: NodeJS.ProcessEnv; input?: string } = {},
): Promise<ShellResult> {
  return run("sh", ["-c", command], cwd, options);
}

export function run(
  file: string,
  args: string[],
  cwd: string,
  options: { timeoutMs?: number; env?: NodeJS.ProcessEnv; input?: string; onStdout?: (chunk: string) => void } = {},
): Promise<ShellResult> {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      cwd,
      // Without the COREPACK setting, corepack waits for a yes before it downloads a package manager.
      env: { ...process.env, CI: "1", FORCE_COLOR: "0", COREPACK_ENABLE_DOWNLOAD_PROMPT: "0", ...options.env },
      stdio: ["pipe", "pipe", "pipe"],
      detached: true,
    });
    let output = "";
    let stdout = "";
    let timedOut = false;
    child.stdout.setEncoding("utf8").on("data", (c: string) => {
      output += c;
      stdout += c;
      options.onStdout?.(c);
    });
    child.stderr.setEncoding("utf8").on("data", (c: string) => (output += c));
    const timer = options.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          try {
            process.kill(-child.pid!, "SIGKILL");
          } catch {
            child.kill("SIGKILL");
          }
        }, options.timeoutMs)
      : undefined;
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, output, stdout, ms: Date.now() - start, timedOut });
    });
    // A program may exit without reading its input (EPIPE); its exit code says how it went.
    child.stdin.on("error", () => {});
    child.stdin.end(options.input ?? "");
  });
}

const GIT_ENV = {
  GIT_AUTHOR_NAME: "agent-bench",
  GIT_AUTHOR_EMAIL: "agent-bench@localhost",
  GIT_COMMITTER_NAME: "agent-bench",
  GIT_COMMITTER_EMAIL: "agent-bench@localhost",
  GIT_CONFIG_NOSYSTEM: "1",
};

async function must(command: string, cwd: string, timeoutMs = 20 * 60_000): Promise<string> {
  const r = await sh(command, cwd, { timeoutMs, env: GIT_ENV });
  if (r.code !== 0) throw new Error(`\`${command}\` failed in ${cwd} (exit ${r.code}${r.timedOut ? ", timed out" : ""}):\n${r.output.slice(-2000)}`);
  return r.output;
}

/** The installed base checkout of a repository at its pinned commit (made once, then reused). */
export async function prepareBase(repo: RepoSpec, workDir: string, log: (s: string) => void = () => {}): Promise<string> {
  const dir = path.join(workDir, "repos", repo.name);
  const marker = path.join(dir, ".git", "agent-bench-ready");
  if (existsSync(marker) && readFileSync(marker, "utf8").trim() === repo.commit) return dir;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  log(`cloning ${repo.url} at ${repo.commit.slice(0, 12)}`);
  await must("git init -q", dir);
  await must(`git fetch -q --depth 1 ${quote(repo.url)} ${repo.commit}`, dir);
  await must("git checkout -q FETCH_HEAD", dir);
  log(`installing ${repo.name}: ${repo.install}`);
  await must(repo.install, dir);
  writeFileSync(marker, `${repo.commit}\n`);
  return dir;
}

/** A fresh copy of the base for one run. */
export function copyBase(base: string, dest: string): void {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(path.dirname(dest), { recursive: true });
  cpSync(base, dest, { recursive: true, verbatimSymlinks: true, force: true });
}

/**
 * Sets the copy up for a task and an arm, then makes its history a single fresh commit: the
 * agent's diff is exactly its own work, and neither the task's `setup.patch` (a real fix, reverted)
 * nor the upstream history that holds the answer can be read from git. Returns the MCP servers to
 * pass to the agent (by name).
 */
export async function setUpRun(repoDir: string, task: TaskSpec, arm: Arm, cliPath: string): Promise<Record<string, unknown>> {
  const setup = path.join(task.dir, "setup.patch");
  if (existsSync(setup)) await must(`git apply --whitespace=nowarn ${quote(setup)}`, repoDir);
  // Some repositories ship their own agent hooks and MCP servers: both arms start without them.
  for (const rel of [".claude/settings.json", ".claude/settings.local.json", ".mcp.json"]) rmSync(path.join(repoDir, rel), { force: true });
  let servers: Record<string, unknown> = {};
  if (arm !== "baseline") {
    const cli = `node ${quote(cliPath)}`;
    await must(`${cli} init --client claude`, repoDir);
    if (arm === "repomind-hooks") await must(`${cli} hooks install`, repoDir);
    // `init` and `hooks` write `npx -y repomind …` for the published package; point them at this build.
    for (const rel of [".mcp.json", ".claude/settings.json"]) {
      const file = path.join(repoDir, rel);
      if (!existsSync(file)) continue;
      writeFileSync(file, readFileSync(file, "utf8").replaceAll('"npx -y repomind', `"${cli.replaceAll('"', '\\"')}`));
      if (rel === ".mcp.json") {
        const doc = JSON.parse(readFileSync(file, "utf8")) as { mcpServers: Record<string, { command: string; args: string[] }> };
        doc.mcpServers.repomind = { command: "node", args: [cliPath, "mcp"] };
        writeFileSync(file, `${JSON.stringify(doc, null, 2)}\n`);
        servers = doc.mcpServers;
      }
    }
  }
  rmSync(path.join(repoDir, ".git"), { recursive: true, force: true });
  await must("git init -q -b main && git add -A && git commit -q --no-verify -m base", repoDir);
  return servers;
}

/** Files changed since the setup commit, including new untracked files (ignored files aren't). */
export async function changedFiles(repoDir: string): Promise<string[]> {
  const out = await must("git add -A && git diff --cached --name-only HEAD", repoDir);
  return out.split("\n").filter(Boolean).sort();
}

export async function diffPatch(repoDir: string): Promise<string> {
  return must("git add -A && git diff --cached HEAD", repoDir);
}

/** Copies the hidden check files in (over anything the agent wrote at those paths). */
export function addCheckFiles(task: TaskSpec, repoDir: string): void {
  for (const [dest, src] of Object.entries(task.check.files)) {
    const full = path.join(repoDir, dest);
    mkdirSync(path.dirname(full), { recursive: true });
    cpSync(path.join(task.dir, src), full);
  }
}

export function quote(s: string): string {
  return `'${s.replaceAll("'", `'\\''`)}'`;
}
