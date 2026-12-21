import assert from "node:assert/strict";
import { test } from "vitest";
import { parseGitHubRepository } from "./repositoryUrl";

test("repository input is normalized to the URL accepted by the API", () => {
  for (const input of [
    "vercel/next.js",
    "github.com/vercel/next.js",
    "https://github.com/vercel/next.js",
    "  https://github.com/vercel/next.js.git/  ",
    "https://www.github.com/vercel/next.js?tab=readme-ov-file#readme",
  ]) {
    assert.deepEqual(parseGitHubRepository(input), {
      owner: "vercel",
      repo: "next.js",
      branch: "HEAD",
      url: "https://github.com/vercel/next.js",
    });
  }
});

test("branch URLs preserve nested branch names", () => {
  assert.deepEqual(parseGitHubRepository("https://github.com/owner/repo/tree/feature/new-ui/"), {
    owner: "owner",
    repo: "repo",
    branch: "feature/new-ui",
    url: "https://github.com/owner/repo/tree/feature/new-ui",
  });
});

test("non-repositories and unrelated or credential-bearing URLs are rejected", () => {
  for (const input of [
    "",
    "vercel",
    "https://github.com/vercel",
    "https://gitlab.com/owner/repo",
    "https://github.com.evil.example/owner/repo",
    "https://user:password@github.com/owner/repo",
    "http://github.com/owner/repo",
    "https://github.com:8443/owner/repo",
    "https://github.com/owner/repo/issues",
    "https://github.com/owner/.git",
    "javascript:alert(1)",
  ]) {
    assert.equal(parseGitHubRepository(input), null, input);
  }
});
