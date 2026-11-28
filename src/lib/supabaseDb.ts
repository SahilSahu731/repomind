import { env } from "@/lib/env";
import {
  localCheckWorkspaceHealth,
  localTransitionAnalysisJob,
  localClaimAnalysisJob,
  localEnsureUserExists,
  localGetAnalysisResultByRepoId,
  localGetJobById,
  localGetLatestCompletedRepo,
  localGetLatestJobByRepoId,
  localGetLatestJobsByRepoIds,
  localGetRepoByGithubUrlAndBranch,
  localGetRepoById,
  localGetRepoByIdForUser,
  localGetUserById,
  localListReposByUser,
} from "@/lib/localWorkspaceDb";
import { shouldUseLocalWorkspaceDatabase } from "@/lib/runtimeMode";

type RequestMethod = "GET" | "POST" | "PATCH";
type LogicalTable = "User" | "Repo" | "Job" | "AnalysisResult";

export type Plan = "FREE" | "PRO" | "ENTERPRISE";
export type RepoStatus = "QUEUED" | "CLONING" | "PARSING" | "ANALYZING" | "COMPLETE" | "FAILED" | "CANCELLED";
export type JobStatus = "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED" | "TIMEOUT" | "CANCELLED";

interface SupabaseQueryOptions {
  count?: "exact";
  select?: string;
  preferReturnRepresentation?: boolean;
}

export interface UserRow {
  id: string;
  plan: Plan;
  creditsRemaining: number;
}

export interface UserSeedInput {
  id: string;
  email?: string | null;
  name?: string | null;
  image?: string | null;
  githubUsername?: string | null;
  plan: Plan;
  creditsRemaining: number;
}

export interface RepoRow {
  id: string;
  userId: string;
  githubUrl: string;
  githubInstallationId?: number | null;
  githubRepositoryId?: string | null;
  isPrivate?: boolean;
  owner: string;
  name: string;
  branch: string;
  status: RepoStatus;
  expiresAt: string | null;
  createdAt: string;
  totalFiles?: number;
  totalLines?: number;
  defaultLanguage?: string | null;
  analyzedAt?: string | null;
  errorMessage?: string | null;
}

export interface JobRow {
  id: string;
  repoId: string;
  status: JobStatus;
  progress: number;
  currentStep: string | null;
  createdAt: string;
  updatedAt?: string;
  errorLog?: string | null;
  completedAt?: string | null;
}

export interface AnalysisResultRow {
  id: string;
  repoId: string;
  summary: string;
  architecture: unknown;
  fileTree: unknown;
  dependencyGraph: unknown;
  entryPoints: unknown;
  startGuide: string;
  fileSummaries: unknown;
  techStack: unknown;
  contributionScore?: unknown;
  createdAt?: string;
}

export interface AnalysisResultInput {
  repoId: string;
  summary: string;
  architecture: unknown;
  fileTree: unknown;
  dependencyGraph: unknown;
  entryPoints: unknown;
  startGuide: string;
  fileSummaries: unknown;
  techStack: unknown;
  contributionScore?: unknown;
}

interface RepoListResult {
  repos: RepoRow[];
  total: number;
}

const TABLE_CANDIDATES: Record<LogicalTable, string[]> = {
  User: ["User", "users", "user_profiles", "Profiles"],
  Repo: ["Repo", "repos", "repository", "repositories"],
  Job: ["Job", "jobs"],
  AnalysisResult: ["AnalysisResult", "analysis_results", "analysisresult"],
};

function getDatabaseConfig() {
  const baseUrl = env.SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;

  if (!baseUrl || !serviceKey) {
    throw new Error("Supabase database is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  }

  return { baseUrl, serviceKey };
}

async function supabaseRequest<T>(
  tablePath: string,
  method: RequestMethod,
  body?: Record<string, unknown>,
  options?: SupabaseQueryOptions
): Promise<{ data: T; count: number | null }> {
  const { baseUrl, serviceKey } = getDatabaseConfig();

  const headers: Record<string, string> = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Content-Type": "application/json",
  };

  if (options?.count) {
    headers.Prefer = `count=${options.count}`;
  }

  if (options?.preferReturnRepresentation) {
    headers.Prefer = headers.Prefer
      ? `${headers.Prefer},return=representation`
      : "return=representation";
  }

  const response = await fetch(`${baseUrl}/rest/v1/${tablePath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => "");
    throw new Error(`Supabase request failed (${response.status}): ${errorBody}`);
  }

  const countHeader = response.headers.get("content-range");
  const count = countHeader && countHeader.includes("/")
    ? Number(countHeader.split("/")[1])
    : null;

  const data = (await response.json().catch(() => [])) as T;
  return { data, count };
}

function encode(value: string): string {
  return encodeURIComponent(value);
}

function isMissingTableError(error: unknown, tableName: string): boolean {
  if (!(error instanceof Error)) {
    return false;
  }

  return error.message.includes("PGRST205") && error.message.includes(`public.${tableName}`);
}

function isMissingTableErrorForAnyCandidate(error: unknown, tableNames: string[]): boolean {
  return tableNames.some((tableName) => isMissingTableError(error, tableName));
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && error.message.includes("23505");
}

async function supabaseRequestWithTableFallback<T>(
  logicalTable: LogicalTable,
  suffix: string,
  method: RequestMethod,
  body?: Record<string, unknown>,
  options?: SupabaseQueryOptions
): Promise<{ data: T; count: number | null }> {
  const candidates = TABLE_CANDIDATES[logicalTable];
  let lastMissingTableError: unknown;

  for (const tableName of candidates) {
    try {
      return await supabaseRequest<T>(`${tableName}${suffix}`, method, body, options);
    } catch (error: unknown) {
      if (isMissingTableError(error, tableName)) {
        lastMissingTableError = error;
        continue;
      }

      throw error;
    }
  }

  throw (
    lastMissingTableError ??
    new Error(`Supabase request failed: No matching table for ${logicalTable}`)
  );
}

export async function listReposByUser(
  userId: string,
  page: number,
  limit: number,
  status?: string
): Promise<RepoListResult> {
  if (shouldUseLocalWorkspaceDatabase()) {
    return localListReposByUser(userId, page, limit, status);
  }

  const from = (page - 1) * limit;
  const filters = [`userId=eq.${encode(userId)}`];
  if (status && status !== "all") {
    filters.push(`status=eq.${encode(status)}`);
  }

  const filterQuery = filters.join("&");

  const result = await supabaseRequestWithTableFallback<RepoRow[]>(
    "Repo",
    `?select=*&${filterQuery}&order=createdAt.desc,id.desc&offset=${from}&limit=${limit}`,
    "GET", undefined, { count: "exact" }
  );

  return {
    repos: result.data,
    total: result.count ?? result.data.length,
  };
}

export async function getRepoByGithubUrlAndBranch(
  githubUrl: string,
  branch: string,
  userId?: string
): Promise<RepoRow | null> {
  if (shouldUseLocalWorkspaceDatabase()) {
    return localGetRepoByGithubUrlAndBranch(githubUrl, branch, userId);
  }

  const userFilter = userId ? `&userId=eq.${encode(userId)}` : "";
  const result = await supabaseRequestWithTableFallback<RepoRow[]>(
    "Repo",
    `?select=*&githubUrl=eq.${encode(githubUrl)}&branch=eq.${encode(branch)}${userFilter}&order=createdAt.desc&limit=1`,
    "GET"
  );

  return result.data[0] ?? null;
}

export async function getLatestCompletedRepo(userId: string, githubUrl: string, branch?: string): Promise<RepoRow | null> {
  if (shouldUseLocalWorkspaceDatabase()) {
    return localGetLatestCompletedRepo(userId, githubUrl, branch);
  }
  // Match GitHub's case-insensitive owner/name while treating underscores literally in LIKE.
  const query = new URLSearchParams({
    select: "*",
    userId: `eq.${userId}`,
    githubUrl: `ilike.${githubUrl.replace(/_/g, "\\_")}`,
    status: "eq.COMPLETE",
    order: "createdAt.desc",
    limit: "1",
  });
  if (branch) query.set("branch", `eq.${branch}`);
  const result = await supabaseRequestWithTableFallback<RepoRow[]>("Repo", `?${query}`, "GET");
  return result.data[0] ?? null;
}

export interface NewRepoInput {
  userId: string;
  githubUrl: string;
  githubInstallationId?: number | null;
  githubRepositoryId?: string | null;
  isPrivate: boolean;
  owner: string;
  name: string;
  branch: string;
  shareSlug: string;
}

export type AnalysisClaim = { kind: "cached"; repoId: string } |
  { kind: "running" | "created"; repoId: string; jobId: string };

export async function claimAnalysisJob(input: NewRepoInput, timeoutMs: number): Promise<AnalysisClaim> {
  const freshSince = new Date(Date.now() - timeoutMs).toISOString();
  if (shouldUseLocalWorkspaceDatabase()) return localClaimAnalysisJob(input, freshSince);
  const response = await supabaseRequest<AnalysisClaim>("rpc/claim_analysis_job", "POST", {
    p_repo: input, p_fresh_since: freshSince,
  });
  return response.data;
}

export async function getRepoById(repoId: string): Promise<{ userId: string } | null> {
  if (shouldUseLocalWorkspaceDatabase()) {
    return localGetRepoById(repoId);
  }

  const result = await supabaseRequestWithTableFallback<Array<{ userId: string }>>(
    "Repo",
    `?select=userId&id=eq.${encode(repoId)}&limit=1`,
    "GET"
  );
  return result.data[0] ?? null;
}

export async function getRepoByIdForUser(repoId: string, userId: string): Promise<RepoRow | null> {
  if (shouldUseLocalWorkspaceDatabase()) {
    return localGetRepoByIdForUser(repoId, userId);
  }

  const result = await supabaseRequestWithTableFallback<RepoRow[]>(
    "Repo",
    `?select=*&id=eq.${encode(repoId)}&userId=eq.${encode(userId)}&limit=1`,
    "GET"
  );

  return result.data[0] ?? null;
}

export async function getLatestJobByRepoId(repoId: string): Promise<JobRow | null> {
  if (shouldUseLocalWorkspaceDatabase()) {
    return localGetLatestJobByRepoId(repoId);
  }

  const result = await supabaseRequestWithTableFallback<JobRow[]>(
    "Job",
    `?select=*&repoId=eq.${encode(repoId)}&order=createdAt.desc&limit=1`,
    "GET"
  );

  return result.data[0] ?? null;
}

type JobTimestamp = Pick<JobRow, "repoId" | "completedAt">;

export function getLatestJobsByRepoIds(repoIds: string[]): Promise<JobRow[]>;
export function getLatestJobsByRepoIds(repoIds: string[], projection: "timestamp"): Promise<JobTimestamp[]>;
export async function getLatestJobsByRepoIds(repoIds: string[], projection?: "timestamp"): Promise<JobTimestamp[]> {
  if (repoIds.length === 0) return [];

  if (shouldUseLocalWorkspaceDatabase()) {
    const jobs = await localGetLatestJobsByRepoIds(repoIds);
    return projection === "timestamp"
      ? jobs.map(({ repoId, completedAt }) => ({ repoId, completedAt }))
      : jobs;
  }

  const select = projection === "timestamp" ? "repoId,completedAt" : "*";
  const latestByRepo = new Map<string, JobTimestamp>();
  const uniqueIds = [...new Set(repoIds)];
  // Query only unresolved repositories so a long job history cannot crowd out other IDs.
  for (let index = 0; index < uniqueIds.length; index += 40) {
    const remaining = new Set(uniqueIds.slice(index, index + 40));
    while (remaining.size > 0) {
      const ids = [...remaining].map(encode).join(",");
      const result = await supabaseRequestWithTableFallback<JobTimestamp[]>(
        "Job",
        `?select=${select}&repoId=in.(${ids})&order=createdAt.desc,id.desc&limit=${remaining.size}`,
        "GET"
      );
      if (!result.data.length) break;
      for (const row of result.data) {
        if (remaining.delete(row.repoId)) latestByRepo.set(row.repoId, row);
      }
    }
  }

  return [...latestByRepo.values()];
}

export async function getJobById(jobId: string): Promise<JobRow | null> {
  if (shouldUseLocalWorkspaceDatabase()) {
    return localGetJobById(jobId);
  }

  const result = await supabaseRequestWithTableFallback<JobRow[]>(
    "Job",
    `?select=*&id=eq.${encode(jobId)}&limit=1`,
    "GET"
  );

  return result.data[0] ?? null;
}

export async function getAnalysisResultByRepoId(repoId: string): Promise<AnalysisResultRow | null> {
  if (shouldUseLocalWorkspaceDatabase()) {
    return localGetAnalysisResultByRepoId(repoId);
  }

  const result = await supabaseRequestWithTableFallback<AnalysisResultRow[]>(
    "AnalysisResult",
    `?select=*&repoId=eq.${encode(repoId)}&limit=1`,
    "GET"
  );

  return result.data[0] ?? null;
}

type JobChange = Pick<JobRow, "status" | "currentStep"> &
  Partial<Pick<JobRow, "progress" | "completedAt" | "errorLog">> & { startedAt?: string };

type RepoChange = Pick<RepoRow, "status"> &
  Partial<Pick<RepoRow, "errorMessage" | "totalFiles" | "totalLines" | "defaultLanguage" | "analyzedAt" | "expiresAt">>;

/** Terminal jobs are immutable. The report, debit and both statuses commit together. */
export async function transitionAnalysisJob(
  jobId: string,
  repoId: string,
  job: JobChange,
  repo: RepoChange,
  result?: AnalysisResultInput
): Promise<JobStatus> {
  if (shouldUseLocalWorkspaceDatabase()) {
    return localTransitionAnalysisJob(jobId, repoId, job, repo, result);
  }
  const response = await supabaseRequest<JobStatus>("rpc/transition_analysis_job", "POST", {
    p_job_id: jobId, p_repo_id: repoId, p_job: job, p_repo: repo, p_result: result ?? null,
  });
  return response.data;
}

export async function getUserById(userId: string): Promise<UserRow | null> {
  if (shouldUseLocalWorkspaceDatabase()) {
    return localGetUserById(userId);
  }

  try {
    const result = await supabaseRequestWithTableFallback<UserRow[]>(
      "User",
      `?select=id,plan,creditsRemaining&id=eq.${encode(userId)}&limit=1`,
      "GET"
    );

    return result.data[0] ?? null;
  } catch (error: unknown) {
    if (isMissingTableErrorForAnyCandidate(error, TABLE_CANDIDATES.User)) {
      return null;
    }

    throw error;
  }
}

export async function ensureUserExists(input: UserSeedInput): Promise<void> {
  const sanitizedCredits = Math.max(0, Math.floor(input.creditsRemaining));

  if (shouldUseLocalWorkspaceDatabase()) {
    return localEnsureUserExists({ ...input, creditsRemaining: sanitizedCredits });
  }

  try {
    const existing = await getUserById(input.id);
    if (existing) {
      await supabaseRequestWithTableFallback<unknown[]>(
        "User",
        `?id=eq.${encode(input.id)}`,
        "PATCH",
        {
          email: input.email ?? null,
          name: input.name ?? null,
          image: input.image ?? null,
          githubUsername: input.githubUsername ?? null,
        }
      );
      return;
    }

    await supabaseRequestWithTableFallback<unknown[]>("User", "", "POST", {
      id: input.id,
      email: input.email ?? null,
      name: input.name ?? null,
      image: input.image ?? null,
      githubUsername: input.githubUsername ?? null,
      plan: input.plan,
      creditsRemaining: sanitizedCredits,
    });
  } catch (error: unknown) {
    if (isUniqueViolation(error)) {
      return;
    }

    throw error;
  }
}

export async function checkSupabaseDatabaseHealth(): Promise<void> {
  if (shouldUseLocalWorkspaceDatabase()) {
    return localCheckWorkspaceHealth();
  }

  await supabaseRequestWithTableFallback<{ id: string }[]>("Repo", "?select=id&limit=1", "GET");
}
