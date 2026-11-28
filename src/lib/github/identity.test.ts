import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { parseEnv } from "node:util";

test("concurrent sign-ins from independent processes preserve each GitHub account", { timeout: 30_000 }, async (t) => {
  const root = process.cwd();
  const directory = await mkdtemp(path.join(tmpdir(), "repomind-concurrent-identity-"));
  const example = parseEnv(await readFile(".env.example", "utf8"));
  const githubIds = ["123", "123", "123", "456", "789"];
  const clients = githubIds.map(() => spawn(process.execPath, [
    "--require", require.resolve("tsx/cjs"), "--eval", `
      const { upsertGitHubUserIdentity } = require(process.argv[1]);
      process.send("ready");
      process.once("message", async (githubUserId) => {
        const user = await upsertGitHubUserIdentity({ githubUserId, login: githubUserId, name: null, email: null, avatarUrl: null });
        process.send(user.id, () => process.disconnect());
      });
    `, path.join(root, "src/lib/github/db.ts"),
  ], {
    cwd: directory, stdio: ["ignore", "ignore", "inherit", "ipc"],
    env: { ...process.env, ...example, NODE_ENV: "test", WORKSPACE_DATABASE_MODE: "local", TSX_TSCONFIG_PATH: path.join(root, "tsconfig.json") },
  }));
  t.after(async () => {
    for (const child of clients) if (child.connected) child.kill();
    await rm(directory, { recursive: true, force: true });
  });
  await Promise.all(clients.map(child => once(child, "message")));
  const ids = await Promise.all(clients.map(async (child, index) => {
    const response = once(child, "message");
    child.send(githubIds[index]);
    return (await response)[0];
  }));
  const data = JSON.parse(await readFile(path.join(directory, ".repomind/github.json"), "utf8")) as {
    identities: Array<{ githubUserId: string; userId: string }>;
  };
  const saved = new Map(data.identities.map(row => [row.githubUserId, row.userId]));
  assert.equal(saved.size, 3);
  assert.deepEqual(ids, githubIds.map(id => saved.get(id)));
  const workspace = JSON.parse(await readFile(path.join(directory, ".repomind/workspace.json"), "utf8"));
  assert.equal(workspace.users.length, 3);
});

test("a returning GitHub owner keeps their legacy workspace after a username change", async (t) => {
  const originalDirectory = process.cwd();
  const example = parseEnv(await readFile(".env.example", "utf8"));
  Object.assign(process.env, example, { NODE_ENV: "test", WORKSPACE_DATABASE_MODE: "local" });
  const directory = await mkdtemp(path.join(tmpdir(), "repomind-identity-"));
  process.chdir(directory);
  t.after(async () => {
    process.chdir(originalDirectory);
    await rm(directory, { recursive: true, force: true });
  });

  const { ensureUserExists, claimAnalysisJob, getRepoByIdForUser } = await import("../supabaseDb");
  const { upsertGitHubUserIdentity } = await import("./db");
  await ensureUserExists({ id: "12345", githubUsername: "old-login", plan: "PRO", creditsRemaining: 1 });
  const profile = { githubUserId: "12345", login: "new-login", name: null, email: null, avatarUrl: null };
  const user = await upsertGitHubUserIdentity(profile);
  assert.equal(user.id, "12345");
  assert.equal(user.plan, "PRO");
  assert.equal(user.creditsRemaining, 1);
  const differentOwner = await upsertGitHubUserIdentity({ ...profile, githubUserId: "67890" });
  assert.notEqual(differentOwner.id, user.id);

  // Earlier releases could create a second workspace before seeing an old report.
  await ensureUserExists({ id: "67890", plan: "FREE", creditsRemaining: 0 });
  const legacyReport = await claimAnalysisJob({
    userId: "67890", githubUrl: "https://github.com/fixture/report", owner: "fixture", name: "report",
    branch: "HEAD", isPrivate: false, githubInstallationId: null, githubRepositoryId: null, shareSlug: "sample",
  }, 60_000);
  await upsertGitHubUserIdentity({ ...profile, githubUserId: "67890" });
  assert.ok(await getRepoByIdForUser(legacyReport.repoId, differentOwner.id));
  assert.equal(await getRepoByIdForUser(legacyReport.repoId, user.id), null);
});
