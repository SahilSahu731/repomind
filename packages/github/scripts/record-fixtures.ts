/**
 * Re-records the ls-refs fixtures in test/fixtures from live GitHub (RM-0502):
 *   pnpm --filter @repomind/github exec tsx scripts/record-fixtures.ts
 */
import { writeFileSync } from "node:fs";
import { lsRefsRequestBody } from "../src/server/lsRefs";

const cases: Array<{ file: string; owner: string; repo: string; prefixes: string[] }> = [
  { file: "next-head", owner: "vercel", repo: "next.js", prefixes: ["HEAD"] },
  { file: "next-canary-v15", owner: "vercel", repo: "next.js", prefixes: ["refs/heads/canary", "refs/tags/canary", "refs/heads/v15.0.0", "refs/tags/v15.0.0"] },
  { file: "vscode-release", owner: "microsoft", repo: "vscode", prefixes: ["refs/heads/release", "refs/tags/release"] },
  { file: "commander-v12", owner: "tj", repo: "commander.js", prefixes: ["refs/heads/v12.0.0", "refs/tags/v12.0.0"] },
  { file: "missing", owner: "repomind-test", repo: "does-not-exist-4242", prefixes: ["HEAD"] },
];

for (const c of cases) {
  const res = await fetch(`https://github.com/${c.owner}/${c.repo}.git/git-upload-pack`, {
    method: "POST",
    headers: { "Content-Type": "application/x-git-upload-pack-request", "Git-Protocol": "version=2", "User-Agent": "repomind" },
    body: lsRefsRequestBody(c.prefixes),
  });
  const body = Buffer.from(await res.arrayBuffer());
  writeFileSync(
    new URL(`../test/fixtures/lsrefs-${c.file}.json`, import.meta.url),
    `${JSON.stringify({ owner: c.owner, repo: c.repo, prefixes: c.prefixes, status: res.status, recordedAt: new Date().toISOString().slice(0, 10), body: body.toString("base64") }, null, 2)}\n`,
  );
  console.log(c.file, res.status, body.length, "bytes");
}
