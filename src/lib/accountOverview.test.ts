import assert from "node:assert/strict";
import test from "node:test";

test("overview includes older repositories and ranks their newly completed jobs", async (t) => {
  Object.assign(process.env, {
    NODE_ENV: "test", WORKSPACE_DATABASE_MODE: "supabase",
    SUPABASE_URL: "https://fixture.invalid", SUPABASE_SERVICE_ROLE_KEY: "test",
    NEXTAUTH_SECRET: "isolated-local-test-secret-with-32-characters", NEXTAUTH_URL: "http://localhost:3000",
    GITHUB_CLIENT_ID: "test", GITHUB_CLIENT_SECRET: "test",
  });
  const user = { id: "owner", plan: "FREE" as const, creditsRemaining: 3, githubUserId: "123", githubUsername: "owner" };
  const now = Date.UTC(2026, 0, 30, 12);
  t.mock.method(Date, "now", () => now);
  const iso = (time: number) => new Date(time).toISOString();
  const repos = Array.from({ length: 241 }, (_, index) => ({
    id: String(index), userId: user.id, name: "project-" + index, owner: index >= 200 ? "another" : "main",
    githubUrl: "https://github.com/main/sample", branch: "HEAD",
    status: index === 239 ? "ANALYZING" : index === 240 ? "FAILED" : "COMPLETE",
    createdAt: iso(now - (index + 31) * 86400000), totalFiles: 1, totalLines: 10,
    defaultLanguage: index >= 200 ? "Rust" : "TypeScript",
  }));
  const jobs = repos.map((repo) => ({
    id: "job-" + repo.id, repoId: repo.id, createdAt: repo.createdAt,
    completedAt: repo.id === "240" ? iso(now) : repo.createdAt,
    status: repo.status, progress: 100, currentStep: repo.status === "FAILED" ? "failed" : "complete",
  }));
  // A frequently reanalyzed repo fills an entire job response ahead of older repositories.
  jobs.splice(1, 0, ...Array.from({ length: 60 }, (_, i) => ({ ...jobs[0], id: "previous-" + i })));
  const fullJobReads = new Set<string>();
  t.mock.method(globalThis, "fetch", async (input: string) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://fixture.invalid");
    const params = url.searchParams;
    const table = url.pathname.split("/").at(-1);
    if (table === "User") return Response.json([user]);
    if (table === "Repo") {
      assert.equal(params.get("userId"), "eq.owner");
      const offset = Number(params.get("offset"));
      const limit = Math.min(Number(params.get("limit")), 80);
      const rows = repos.slice(offset, offset + limit);
      return Response.json(rows, { headers: { "content-range": `${offset}-${offset + rows.length - 1}/${repos.length}` } });
    }
    assert.equal(table, "Job");
    const ids = params.get("repoId")!.slice(4, -1).split(",");
    assert.ok(ids.length <= 40);
    const matches = jobs.filter(job => ids.includes(job.repoId)).slice(0, Number(params.get("limit")));
    if (params.get("select") === "*") {
      for (const id of ids) fullJobReads.add(id);
      return Response.json(matches);
    }
    assert.equal(params.get("select"), "repoId,completedAt");
    return Response.json(matches.map(({ repoId, completedAt }) => ({ repoId, completedAt })));
  });

  const { getAccountOverview } = await import("./accountOverview");
  const overview = await getAccountOverview(user);
  assert.deepEqual(overview.summary, {
    totalRepositories: 241, reportsReady: 239, needsAttention: 1, inProgress: 1,
    totalFiles: 241, totalLines: 2410, uniqueOwners: 2, activeDays: 1, completionRate: 100, topLanguage: "TypeScript",
  });
  assert.deepEqual(overview.languages.map(({ name, count }) => [name, count]), [["TypeScript", 200], ["Rust", 41]]);
  assert.equal(overview.repositories.length, 12);
  assert.equal(overview.repositories[0].latestJob?.id, "job-0");
  assert.equal(overview.activity.length, 30);
  assert.equal(overview.activity[0].repoId, "240");
  assert.equal(overview.activity[0].currentStep, "failed");
  assert.deepEqual(fullJobReads, new Set([...overview.repositories.map(repo => repo.id), ...overview.activity.map(item => item.repoId)]));
});
