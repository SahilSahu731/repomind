import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import type { DependencyGraph, TechStack, ArchitectureAnalysis } from "@/types";

test("analysis persists an accurate report and charges once across duplicates, redelivery and cancellation", async (t) => {
  const previousDirectory = process.cwd();
  const temp = await mkdtemp(path.join(tmpdir(), "repomind-job-test-"));
  t.after(async () => {
    process.chdir(previousDirectory);
    await rm(temp, { recursive: true, force: true });
  });

  const checkout = path.join(temp, "fixture");
  await mkdir(path.join(checkout, "src", "lib"), { recursive: true });
  await mkdir(path.join(checkout, ".github", "workflows"), { recursive: true });
  await writeFile(path.join(checkout, "src", "main.ts"), [
    'import {', '  hello,', '} from "@/lib/message";',
    'require("./lib/common");', 'import("./lib/lazy");', 'console.log(hello);', '',
  ].join("\n"));
  await writeFile(path.join(checkout, "src", "lib", "message.ts"), 'export const hello = "hello";\n');
  await writeFile(path.join(checkout, "src", "lib", "common.cjs"), "");
  await writeFile(path.join(checkout, "src", "lib", "lazy.ts"), "");
  await writeFile(path.join(checkout, ".github", "workflows", "checks.yml"), "name: checks\n");
  await writeFile(path.join(checkout, "package.json"), '{"devDependencies":{"vitest":"1"}}');
  await writeFile(path.join(checkout, "readme.md"), "# Getting started\n");
  const git = (...args: string[]) => execFileSync("git", [
    "-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgSign=false",
    "-c", "core.hooksPath=/dev/null", ...args,
  ], { cwd: checkout, stdio: "pipe" });
  git("init", "-b", "main");
  git("add", ".");
  git("commit", "-m", "Fixture");

  // The real Git client clones a disposable repository even on machines with live credentials.
  Object.assign(process.env, {
    NODE_ENV: "test", WORKSPACE_DATABASE_MODE: "local", GEMINI_API_KEY: "", VERCEL: "",
    NEXTAUTH_URL: "http://localhost:3000", NEXTAUTH_SECRET: "local-test-secret-at-least-32-characters",
    GITHUB_CLIENT_ID: "test", GITHUB_CLIENT_SECRET: "test", SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_ANON_KEY: "test", GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `url.file://${checkout}.insteadOf`, GIT_CONFIG_VALUE_0: "https://github.com/test/project",
  });
  process.chdir(temp);
  const db = await import("../supabaseDb");
  const { processAnalyzeRepoJob } = await import("./processAnalysisJob");
  const input = {
    userId: "test", githubUrl: "https://github.com/test/project", isPrivate: false, owner: "test",
    name: "project", branch: "HEAD", shareSlug: "demo",
  };
  await db.ensureUserExists({ id: input.userId, plan: "FREE", creditsRemaining: 1 });
  const [first, duplicate] = await Promise.all([db.claimAnalysisJob(input, 60000), db.claimAnalysisJob(input, 60000)]);
  assert.ok(first.kind === "created");
  assert.ok(duplicate.kind === "running");
  assert.equal(duplicate.jobId, first.jobId);

  const payload = {
    ...input, repo: input.name, repoId: first.repoId, jobId: first.jobId,
    githubInstallationId: null, githubRepositoryId: null,
  };
  const run = (data: typeof payload) => processAnalyzeRepoJob(data, { attemptsMade: 0, maxAttempts: 1 });
  await run(payload);
  await run(payload);
  assert.equal((await db.getJobById(first.jobId))?.status, "COMPLETED");
  const completedRepo = await db.getRepoByIdForUser(first.repoId, input.userId);
  assert.equal(completedRepo?.totalFiles, 7);
  assert.equal(completedRepo?.totalLines, 10);
  assert.equal((await db.getUserById(input.userId))?.creditsRemaining, 0);
  assert.equal((await db.claimAnalysisJob(input, 60000)).kind, "cached");
  const report = await db.getAnalysisResultByRepoId(first.repoId);
  assert.ok(report);
  const graph = report.dependencyGraph as DependencyGraph;
  assert.deepEqual(graph.edges.map((edge) => [edge.type, edge.target]).sort(), [
    ["dynamic", "src/lib/lazy.ts"], ["import", "src/lib/message.ts"], ["require", "src/lib/common.cjs"],
  ]);
  assert.equal(graph.stats.components, 4);
  assert.deepEqual((report.techStack as TechStack).cicd, ["GitHub Actions"]);
  assert.ok((report.architecture as ArchitectureAnalysis).modules.some((module) => module.path === "src"));

  const another = await db.claimAnalysisJob({ ...input, branch: "main" }, 60000);
  assert.ok(another.kind === "created");
  await assert.rejects(run({ ...payload, ...another, branch: "main" }), /CREDITS_EXHAUSTED/);
  assert.equal((await db.getJobById(another.jobId))?.status, "FAILED");
  assert.equal(await db.getAnalysisResultByRepoId(another.repoId), null);

  const cancelled = await db.claimAnalysisJob({ ...input, branch: "missing" }, 60000);
  assert.ok(cancelled.kind === "created");
  await db.transitionAnalysisJob(cancelled.jobId, cancelled.repoId,
    { status: "CANCELLED", currentStep: "cancelled" }, { status: "CANCELLED" });
  await run({ ...payload, ...cancelled, branch: "missing" });
  assert.equal((await db.getJobById(cancelled.jobId))?.status, "CANCELLED");
  assert.equal((await db.getUserById(input.userId))?.creditsRemaining, 0);
});
