/** Loads and checks the task set: `tasks/repos.json` and one folder per task with a `task.json`. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TASK_KINDS, type RepoSpec, type TaskSpec } from "./types";

export const TASKS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../tasks");

export interface TaskSet {
  repos: Map<string, RepoSpec>;
  tasks: TaskSpec[];
}

/** Throws with every problem found, so a broken task set fails before any agent runs. */
export function loadTasks(dir: string = TASKS_DIR): TaskSet {
  const problems: string[] = [];
  const repoList = JSON.parse(readFileSync(path.join(dir, "repos.json"), "utf8")) as RepoSpec[];
  const repos = new Map<string, RepoSpec>();
  for (const r of repoList) {
    if (!/^[0-9a-f]{40}$/.test(r.commit)) problems.push(`repo ${r.name}: commit must be a full SHA`);
    if (!r.url || !r.install || !r.build) problems.push(`repo ${r.name}: url, install and build are required`);
    repos.set(r.name, r);
  }
  const tasks: TaskSpec[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
    const taskDir = path.join(dir, entry);
    const file = path.join(taskDir, "task.json");
    if (!existsSync(file)) continue;
    const t = { ...(JSON.parse(readFileSync(file, "utf8")) as Omit<TaskSpec, "dir">), dir: taskDir };
    const where = `task ${entry}`;
    if (t.id !== entry) problems.push(`${where}: id must match the folder name`);
    if (!repos.has(t.repo)) problems.push(`${where}: unknown repo "${t.repo}"`);
    if (!(TASK_KINDS as readonly string[]).includes(t.kind)) problems.push(`${where}: kind must be one of ${TASK_KINDS.join(", ")}`);
    if (!t.prompt?.trim()) problems.push(`${where}: prompt is empty`);
    if (!t.check?.command) problems.push(`${where}: check.command is required`);
    for (const [dest, src] of Object.entries(t.check?.files ?? {})) {
      if (path.isAbsolute(dest) || dest.split("/").includes("..")) problems.push(`${where}: check file "${dest}" must stay inside the repo`);
      if (!existsSync(path.join(taskDir, src))) problems.push(`${where}: missing check file ${src}`);
    }
    if (!existsSync(path.join(taskDir, "solution.patch"))) problems.push(`${where}: missing solution.patch`);
    tasks.push(t);
  }
  if (problems.length) throw new Error(`The task set has problems:\n- ${problems.join("\n- ")}`);
  return { repos, tasks };
}

/** What every agent is told around the task's own prompt (identical across arms). */
export function fullPrompt(task: TaskSpec): string {
  return `${task.prompt.trim()}

Make the change completely, in this repository, without asking questions. Keep the existing code style. Don't commit.`;
}
