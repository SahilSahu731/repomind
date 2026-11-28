import type { Session } from "next-auth";
import {
  getLatestJobsByRepoIds,
  getUserById,
  listReposByUser,
  type RepoRow,
} from "@/lib/supabaseDb";
import type {
  AccountActivityItem,
  AccountOverview,
  AccountRepository,
} from "@/types/account";

const ACTIVE_STATUSES = new Set<RepoRow["status"]>([
  "QUEUED",
  "CLONING",
  "PARSING",
  "ANALYZING",
]);

export async function getAccountOverview(user: NonNullable<Session["user"]>): Promise<AccountOverview> {
  const [storedUser, repositoryResult] = await Promise.all([
    getUserById(user.id),
    listReposByUser(user.id, 1, 200, "all"),
  ]);

  const repoById = new Map(repositoryResult.repos.map((repo) => [repo.id, repo]));
  const pageSize = repositoryResult.repos.length;
  for (let page = 2; pageSize > 0 && (page - 1) * pageSize < repositoryResult.total; page++) {
    const result = await listReposByUser(user.id, page, pageSize, "all");
    for (const repo of result.repos) repoById.set(repo.id, repo);
    if (result.repos.length < pageSize) break;
  }
  const repositories = [...repoById.values()];
  const timestamps = await getLatestJobsByRepoIds([...repoById.keys()], "timestamp");
  const completedAt = new Map(timestamps.map((job) => [job.repoId, job.completedAt]));
  const occurredAt = (repo: RepoRow) => completedAt.get(repo.id) ?? repo.analyzedAt ?? repo.createdAt;
  const recentActivity = [...repositories]
    .sort((a, b) => Date.parse(occurredAt(b)) - Date.parse(occurredAt(a)))
    .slice(0, 30);
  const recentRepos = repositories.slice(0, 12);
  const detailIds = new Set([...recentRepos, ...recentActivity].map((repo) => repo.id));
  const latestJobs = await getLatestJobsByRepoIds([...detailIds]);
  const latestJobByRepo = new Map(latestJobs.map((job) => [job.repoId, job]));
  const recentRepositories: AccountRepository[] = recentRepos.map((repo) => ({
    ...repo,
    latestJob: latestJobByRepo.get(repo.id) ?? null,
  }));

  const reportsReady = repositories.filter((repo) => repo.status === "COMPLETE").length;
  const needsAttention = repositories.filter((repo) => repo.status === "FAILED").length;
  const inProgress = repositories.filter((repo) => ACTIVE_STATUSES.has(repo.status)).length;
  const totalFiles = repositories.reduce((total, repo) => total + (repo.totalFiles ?? 0), 0);
  const totalLines = repositories.reduce((total, repo) => total + (repo.totalLines ?? 0), 0);
  const uniqueOwners = new Set(repositories.map((repo) => repo.owner.toLowerCase())).size;
  const terminalCount = reportsReady + needsAttention;
  const completionRate = terminalCount > 0
    ? Math.round((reportsReady / terminalCount) * 100)
    : 0;

  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const activeDays = new Set(
    repositories
      .map(occurredAt)
      .filter((value) => Date.parse(value) >= thirtyDaysAgo)
      .map((value) => value.slice(0, 10))
  ).size;

  const languageCounts = new Map<string, number>();
  for (const repo of repositories) {
    if (repo.defaultLanguage) {
      languageCounts.set(
        repo.defaultLanguage,
        (languageCounts.get(repo.defaultLanguage) ?? 0) + 1
      );
    }
  }

  const detectedLanguageTotal = [...languageCounts.values()].reduce(
    (total, count) => total + count,
    0
  );
  const languages = [...languageCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([name, count]) => ({
      name,
      count,
      percentage: detectedLanguageTotal > 0
        ? Math.round((count / detectedLanguageTotal) * 100)
        : 0,
    }));

  const activity: AccountActivityItem[] = recentActivity.map((repo) => {
    const job = latestJobByRepo.get(repo.id);
    return {
      id: `${repo.id}-${job?.id ?? "repository"}`,
      repoId: repo.id,
      owner: repo.owner,
      name: repo.name,
      branch: repo.branch,
      status: repo.status,
      progress: job?.progress ?? (repo.status === "COMPLETE" ? 100 : 0),
      currentStep: job?.currentStep ?? null,
      occurredAt: occurredAt(repo),
    };
  });

  const overview: AccountOverview = {
    user: {
      id: user.id,
      name: user.name ?? null,
      email: user.email ?? null,
      image: user.image ?? null,
      githubUsername: user.githubUsername ?? null,
      plan: storedUser?.plan ?? user.plan,
      creditsRemaining:
        storedUser?.creditsRemaining ?? user.creditsRemaining,
    },
    summary: {
      totalRepositories: repositories.length,
      reportsReady,
      inProgress,
      needsAttention,
      totalFiles,
      totalLines,
      uniqueOwners,
      activeDays,
      completionRate,
      topLanguage: languages[0]?.name ?? null,
    },
    languages,
    repositories: recentRepositories,
    activity,
    generatedAt: new Date().toISOString(),
  };

  return overview;
}
