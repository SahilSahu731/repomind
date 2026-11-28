import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { MAX_FILE_SIZE } from "@/lib/constants";
import { createGitHubInstallationToken } from "@/lib/github/app";
import { transitionAnalysisJob, type RepoStatus } from "@/lib/supabaseDb";
import { analyzeWithAI } from "@/lib/services/analyzer";
import { cleanupRepo, cloneRepo } from "@/lib/services/cloner";
import { calculateContributionScore } from "@/lib/services/contributionScore";
import { detectEntryPoints } from "@/lib/services/entryDetector";
import { buildDependencyGraph } from "@/lib/services/graphBuilder";
import { walkDirectory } from "@/lib/services/parser";
import { detectTechStack } from "@/lib/services/techDetector";

export interface AnalyzeRepoJobData {
  repoId: string;
  jobId: string;
  githubUrl: string;
  // Credentials are minted by the worker and never stored in the queue.
  githubInstallationId: number | null;
  githubRepositoryId: string | null;
  isPrivate: boolean;
  owner: string;
  repo: string;
  branch: string;
}

interface ProcessJobOptions {
  attemptsMade: number;
  maxAttempts: number;
}

export function isRecoverableAnalysisError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return !/REPO_NOT_FOUND|BRANCH_NOT_FOUND|INVALID_|CREDITS_EXHAUSTED|too large to analyze safely|permission to read/i.test(message);
}

export async function processAnalyzeRepoJob(
  data: AnalyzeRepoJobData,
  options: ProcessJobOptions,
): Promise<void> {
  const { repoId, jobId, githubUrl, githubInstallationId, githubRepositoryId, owner, repo, branch } = data;
  let workDir: string | undefined;

  async function progress(percent: number, step: string, status: RepoStatus, startedAt?: string) {
    const actual = await transitionAnalysisJob(
      jobId, repoId,
      { status: "PROCESSING", currentStep: step, progress: percent, startedAt, errorLog: null },
      { status, errorMessage: null },
    );
    return actual === "PROCESSING";
  }

  try {
    if (!await progress(8, "fetching_repository", "CLONING", new Date().toISOString())) return;
    // Each delivery has its own checkout, including concurrent redeliveries.
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), "repomind-"));
    const targetDir = path.join(workDir, "repository");
    const installationToken = githubInstallationId
      ? await createGitHubInstallationToken(githubInstallationId, githubRepositoryId ?? undefined)
      : null;
    await cloneRepo(githubUrl, branch, targetDir, { accessToken: installationToken?.token });

    if (!await progress(28, "parsing_source", "PARSING")) return;
    const { tree, flatFiles, stats } = await walkDirectory(targetDir, targetDir);
    tree.name = repo;

    if (!await progress(45, "detecting_stack", "PARSING")) return;
    const techStack = await detectTechStack(targetDir, flatFiles);

    if (!await progress(60, "building_graph", "ANALYZING")) return;
    const depGraph = await buildDependencyGraph(flatFiles, targetDir);

    if (!await progress(72, "detecting_entry_points", "ANALYZING")) return;
    const entryPoints = await detectEntryPoints(flatFiles, depGraph);
    const readmeFile = flatFiles.find((file) => /^readme(?:\.md)?$/i.test(file.path));
    const readme = readmeFile ? readFileIfExists(path.join(targetDir, readmeFile.path)) : undefined;
    const packageJson = readFileIfExists(path.join(targetDir, "package.json"));

    if (!await progress(86, "generating_analysis", "ANALYZING")) return;
    const aiResult = await analyzeWithAI({
      fileTree: tree, flatFiles, depGraph, techStack, entryPoints, readme, packageJson, owner, repo,
    });

    if (!await progress(95, "persisting_results", "ANALYZING")) return;
    const contributionScore = calculateContributionScore({
      fileTree: flatFiles.map((file) => file.path), readmeContent: readme,
    });
    const completedAt = new Date();
    await transitionAnalysisJob(
      jobId, repoId,
      { status: "COMPLETED", currentStep: "complete", progress: 100, completedAt: completedAt.toISOString(), errorLog: null },
      {
        status: "COMPLETE", totalFiles: stats.totalFiles, totalLines: stats.totalLines,
        defaultLanguage: stats.primaryLanguage, analyzedAt: completedAt.toISOString(),
        expiresAt: new Date(completedAt.getTime() + 24 * 60 * 60 * 1000).toISOString(), errorMessage: null,
      },
      { repoId, ...aiResult, fileTree: tree, dependencyGraph: depGraph, entryPoints, techStack, contributionScore },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown analysis error";
    const retry = isRecoverableAnalysisError(error) && options.attemptsMade + 1 < options.maxAttempts;
    const actual = await transitionAnalysisJob(
      jobId, repoId,
      retry
        ? { status: "QUEUED", currentStep: `retrying_${options.attemptsMade + 1}`, errorLog: message }
        : { status: "FAILED", currentStep: "failed", progress: 0, errorLog: message, completedAt: new Date().toISOString() },
      retry
        ? { status: "QUEUED", errorMessage: "A temporary failure occurred. RepoMind will retry automatically." }
        : { status: "FAILED", errorMessage: message },
    );
    if (actual === "CANCELLED" || actual === "COMPLETED") return;
    throw error;
  } finally {
    if (workDir) await cleanupRepo(workDir);
  }
}

function readFileIfExists(filePath: string): string | undefined {
  try {
    const stat = fs.lstatSync(filePath);
    if (!stat.isFile() || stat.size > MAX_FILE_SIZE) return undefined;
    return fs.readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }
}
