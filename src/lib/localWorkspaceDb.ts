import { randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  rename,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { withLocalFileLock } from "@/lib/localFileLock";
import type {
  AnalysisClaim,
  NewRepoInput,
  AnalysisResultInput,
  AnalysisResultRow,
  JobRow,
  JobStatus,
  Plan,
  RepoRow,
  UserSeedInput,
} from "@/lib/supabaseDb";

interface LocalUserRow {
  id: string;
  email: string | null;
  name: string | null;
  image: string | null;
  githubUsername: string | null;
  plan: Plan;
  creditsRemaining: number;
  createdAt: string;
  updatedAt: string;
}

interface LocalWorkspaceData {
  version: 1;
  users: LocalUserRow[];
  repos: RepoRow[];
  jobs: JobRow[];
  analysisResults: AnalysisResultRow[];
}

interface RepoListResult {
  repos: RepoRow[];
  total: number;
}

const workspaceDirectory = path.join(process.cwd(), ".repomind");
const workspaceFile = path.join(workspaceDirectory, "workspace.json");
const workspaceLockFile = path.join(workspaceDirectory, "workspace.lock");
let mutationQueue: Promise<void> = Promise.resolve();

function emptyWorkspace(): LocalWorkspaceData {
  return {
    version: 1,
    users: [],
    repos: [],
    jobs: [],
    analysisResults: [],
  };
}

function isWorkspaceData(value: unknown): value is LocalWorkspaceData {
  if (!value || typeof value !== "object") {
    return false;
  }

  const candidate = value as Partial<LocalWorkspaceData>;
  return (
    candidate.version === 1 &&
    Array.isArray(candidate.users) &&
    Array.isArray(candidate.repos) &&
    Array.isArray(candidate.jobs) &&
    Array.isArray(candidate.analysisResults)
  );
}

async function readWorkspace(): Promise<LocalWorkspaceData> {
  try {
    const contents = await readFile(workspaceFile, "utf8");
    const parsed = JSON.parse(contents) as unknown;
    if (!isWorkspaceData(parsed)) {
      throw new Error("Local workspace database has an invalid format");
    }
    return parsed;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return emptyWorkspace();
    }
    throw error;
  }
}

async function writeWorkspace(workspace: LocalWorkspaceData): Promise<void> {
  await mkdir(workspaceDirectory, { recursive: true });
  const temporaryFile = path.join(
    workspaceDirectory,
    `workspace-${process.pid}-${randomUUID()}.tmp`
  );

  try {
    await writeFile(temporaryFile, JSON.stringify(workspace, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    await rename(temporaryFile, workspaceFile);
  } catch (error) {
    await unlink(temporaryFile).catch(() => undefined);
    throw error;
  }
}

async function readConsistentWorkspace(): Promise<LocalWorkspaceData> {
  await mutationQueue;
  return readWorkspace();
}

async function mutateWorkspace<T>(
  mutate: (workspace: LocalWorkspaceData) => T | Promise<T>
): Promise<T> {
  const operation = mutationQueue.then(() =>
    withLocalFileLock(workspaceLockFile, async () => {
      const workspace = await readWorkspace();
      const result = await mutate(workspace);
      await writeWorkspace(workspace);
      return result;
    })
  );

  mutationQueue = operation.then(
    () => undefined,
    () => undefined
  );
  return operation;
}

export async function localListReposByUser(
  userId: string,
  page: number,
  limit: number,
  status?: string
): Promise<RepoListResult> {
  const workspace = await readConsistentWorkspace();
  const matching = workspace.repos
    .filter((repo) => repo.userId === userId && (!status || status === "all" || repo.status === status))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id));
  const offset = (page - 1) * limit;

  return {
    repos: matching.slice(offset, offset + limit),
    total: matching.length,
  };
}

export async function localGetRepoByGithubUrlAndBranch(
  githubUrl: string,
  branch: string,
  userId?: string
): Promise<RepoRow | null> {
  const workspace = await readConsistentWorkspace();
  return (
    workspace.repos
      .filter(
        (repo) =>
          repo.githubUrl === githubUrl &&
          repo.branch === branch &&
          (!userId || repo.userId === userId)
      )
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] ?? null
  );
}

export async function localGetLatestCompletedRepo(userId: string, githubUrl: string, branch?: string): Promise<RepoRow | null> {
  const workspace = await readConsistentWorkspace();
  const matches = workspace.repos.filter((repo) =>
    repo.userId === userId && repo.status === "COMPLETE" &&
    repo.githubUrl.toLowerCase() === githubUrl.toLowerCase() &&
    (!branch || repo.branch === branch)
  );
  return matches.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] ?? null;
}

export async function localClaimAnalysisJob(input: NewRepoInput, freshSince: string): Promise<AnalysisClaim> {
  return mutateWorkspace((workspace) => {
    const now = new Date().toISOString();
    const previous = workspace.repos.filter((repo) =>
      repo.userId === input.userId && repo.githubUrl === input.githubUrl && repo.branch === input.branch
    ).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
    if (previous?.status === "COMPLETE" && previous.expiresAt && Date.parse(previous.expiresAt) > Date.now()) {
      return { kind: "cached", repoId: previous.id };
    }
    if (previous && !["COMPLETE", "FAILED", "CANCELLED"].includes(previous.status)) {
      const job = workspace.jobs.filter((item) => item.repoId === previous.id)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
      const active = job?.status === "QUEUED" || job?.status === "PROCESSING";
      if (active && Date.parse(job.updatedAt ?? job.createdAt) >= Date.parse(freshSince)) {
        return { kind: "running", repoId: previous.id, jobId: job.id };
      }
      const message = "Previous analysis stopped before completion and was replaced.";
      if (active) Object.assign(job, {
        status: "FAILED", progress: 0, currentStep: "failed", errorLog: message, completedAt: now, updatedAt: now,
      });
      Object.assign(previous, { status: "FAILED", errorMessage: message });
    }

    const repoId = randomUUID();
    const jobId = randomUUID();
    workspace.repos.push({ ...input, id: repoId, status: "QUEUED", createdAt: now, expiresAt: null });
    workspace.jobs.push({
      id: jobId, repoId, status: "QUEUED", progress: 0, currentStep: "queued", createdAt: now, updatedAt: now,
    });
    return { kind: "created", repoId, jobId };
  });
}

export async function localGetRepoById(repoId: string): Promise<{ userId: string } | null> {
  const workspace = await readConsistentWorkspace();
  const repo = workspace.repos.find((candidate) => candidate.id === repoId);
  return repo ? { userId: repo.userId } : null;
}

export async function localGetRepoByIdForUser(
  repoId: string,
  userId: string
): Promise<RepoRow | null> {
  const workspace = await readConsistentWorkspace();
  return workspace.repos.find((repo) => repo.id === repoId && repo.userId === userId) ?? null;
}

export async function localGetLatestJobByRepoId(repoId: string): Promise<JobRow | null> {
  const workspace = await readConsistentWorkspace();
  return (
    workspace.jobs
      .filter((job) => job.repoId === repoId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] ?? null
  );
}

export async function localGetLatestJobsByRepoIds(repoIds: string[]): Promise<JobRow[]> {
  if (repoIds.length === 0) return [];

  const workspace = await readConsistentWorkspace();
  const requested = new Set(repoIds);
  const latestByRepo = new Map<string, JobRow>();

  for (const job of [...workspace.jobs].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id.localeCompare(a.id)
  )) {
    if (requested.has(job.repoId) && !latestByRepo.has(job.repoId)) {
      latestByRepo.set(job.repoId, job);
    }
  }

  return [...latestByRepo.values()];
}

export async function localGetJobById(jobId: string): Promise<JobRow | null> {
  const workspace = await readConsistentWorkspace();
  return workspace.jobs.find((job) => job.id === jobId) ?? null;
}

export async function localGetAnalysisResultByRepoId(
  repoId: string
): Promise<AnalysisResultRow | null> {
  const workspace = await readConsistentWorkspace();
  return workspace.analysisResults.find((result) => result.repoId === repoId) ?? null;
}

export async function localTransitionAnalysisJob(
  jobId: string,
  repoId: string,
  jobChanges: Partial<JobRow> & { status: JobStatus },
  repoChanges: Partial<RepoRow>,
  result?: AnalysisResultInput
): Promise<JobStatus> {
  return mutateWorkspace((workspace) => {
    const job = workspace.jobs.find((item) => item.id === jobId && item.repoId === repoId);
    const repo = workspace.repos.find((item) => item.id === repoId);
    if (!job || !repo) throw new Error("REPO_NOT_FOUND: Missing analysis job or repository");
    if (job.status !== "QUEUED" && job.status !== "PROCESSING") return job.status;

    const now = new Date().toISOString();
    if (jobChanges.status === "COMPLETED") {
      if (!result || result.repoId !== repoId) throw new Error("Missing analysis result");
      const user = workspace.users.find((item) => item.id === repo.userId);
      if (!user) throw new Error("REPO_NOT_FOUND: Missing repository owner");
      if (user.plan === "FREE") {
        if (user.creditsRemaining <= 0) throw new Error("CREDITS_EXHAUSTED: No credits remaining for analysis");
        user.creditsRemaining -= 1;
        user.updatedAt = now;
      }

      // A retry can encounter a result written by a previous worker version.
      const existing = workspace.analysisResults.find((item) => item.repoId === repoId);
      if (existing) Object.assign(existing, result);
      else workspace.analysisResults.push({ ...result, id: randomUUID(), createdAt: now });
    }

    Object.assign(job, jobChanges, { updatedAt: now });
    Object.assign(repo, repoChanges);
    return job.status;
  });
}

export async function localGetUserById(
  userId: string
): Promise<Pick<LocalUserRow, "id" | "plan" | "creditsRemaining"> | null> {
  const workspace = await readConsistentWorkspace();
  const user = workspace.users.find((candidate) => candidate.id === userId);
  return user
    ? { id: user.id, plan: user.plan, creditsRemaining: user.creditsRemaining }
    : null;
}

export async function localEnsureUserExists(input: UserSeedInput): Promise<void> {
  await mutateWorkspace((workspace) => {
    const now = new Date().toISOString();
    const index = workspace.users.findIndex((user) => user.id === input.id);

    if (index >= 0) {
      const existing = workspace.users[index];
      workspace.users[index] = {
        ...existing,
        email: input.email ?? existing.email,
        name: input.name ?? existing.name,
        image: input.image ?? existing.image,
        githubUsername: input.githubUsername ?? existing.githubUsername,
        updatedAt: now,
      };
      return;
    }

    workspace.users.push({
      id: input.id,
      email: input.email ?? null,
      name: input.name ?? null,
      image: input.image ?? null,
      githubUsername: input.githubUsername ?? null,
      plan: input.plan,
      creditsRemaining: Math.max(0, Math.floor(input.creditsRemaining)),
      createdAt: now,
      updatedAt: now,
    });
  });
}

export async function localCheckWorkspaceHealth(): Promise<void> {
  await readConsistentWorkspace();
}

export async function localMoveLegacyGitHubReports(legacyId: string, userId: string): Promise<void> {
  await mutateWorkspace((workspace) => {
    for (const repo of workspace.repos) {
      if (repo.userId === legacyId) repo.userId = userId;
    }
  });
}
