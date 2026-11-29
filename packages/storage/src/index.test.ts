import { describe, expect, it } from "vitest";
import { graphArtifactKey } from "./index";

describe("@repomind/storage smoke", () => {
  const sha = "a".repeat(40);
  it("builds immutable artifact keys", () => {
    expect(graphArtifactKey({ repoId: "r1", commitSha: sha, compat: 1 })).toBe(`graphs/r1/${sha}/c1.json`);
  });
  it("rejects short SHAs", () => {
    expect(() => graphArtifactKey({ repoId: "r1", commitSha: "abc", compat: 1 })).toThrow();
  });
});
