import { describe, expect, it } from "vitest";
import { parseGitHubRepository, repoMindPath } from "./index";

describe("@repomind/github", () => {
  it("swaps a GitHub URL for a RepoMind path", () => {
    const parsed = parseGitHubRepository("https://github.com/vercel/next.js");
    expect(parsed && repoMindPath(parsed)).toBe("/vercel/next.js");
  });
});
