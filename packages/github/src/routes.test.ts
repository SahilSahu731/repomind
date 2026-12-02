import { describe, expect, it } from "vitest";
import { APP_PAGES, decodeSegments, gitHubUrlFor, isShaLike, isValidOwner, isValidRepo, mapPathFor } from "./routes";

describe("owner and repo validation (05 §9.1)", () => {
  it.each(["vercel", "a", "my-org", "A1", "x".repeat(39)])("accepts owner %s", (o) => expect(isValidOwner(o)).toBe(true));
  it.each(["", "-lead", "has_underscore", "dot.ted", "x".repeat(40), "sp ace", "ünï"])("rejects owner %s", (o) =>
    expect(isValidOwner(o)).toBe(false),
  );
  it.each(["next.js", "repo_name", "-x", "a", ".github", "x".repeat(100)])("accepts repo %s", (r) => expect(isValidRepo(r)).toBe(true));
  it.each([".", "..", "", "x".repeat(101), "a/b", "sp ace", "naïve"])("rejects repo %s", (r) => expect(isValidRepo(r)).toBe(false));
});

describe("catch-all segments", () => {
  it("decodes refs with slashes, spaces and unicode", () => {
    expect(decodeSegments(["feature", "login%20page", "src", "caf%C3%A9.ts"])).toEqual(["feature", "login page", "src", "café.ts"]);
  });
  it("rejects invalid encodings", () => {
    expect(decodeSegments(["ok", "%E0%A4%A"])).toBeNull();
  });
});

describe("URL swap", () => {
  it("maps each shape back to GitHub", () => {
    expect(gitHubUrlFor({ kind: "repo", owner: "vercel", repo: "next.js" })).toBe("https://github.com/vercel/next.js");
    expect(gitHubUrlFor({ kind: "tree", owner: "o", repo: "r", rest: "feat/x/src dir" })).toBe("https://github.com/o/r/tree/feat/x/src%20dir");
    expect(gitHubUrlFor({ kind: "blob", owner: "o", repo: "r", rest: "main/café.ts" })).toBe("https://github.com/o/r/blob/main/caf%C3%A9.ts");
    expect(gitHubUrlFor({ kind: "commit", owner: "o", repo: "r", sha: "abc1234" })).toBe("https://github.com/o/r/commit/abc1234");
  });
  it("rewrites casing to the canonical name", () => {
    expect(mapPathFor({ kind: "tree", owner: "VERCEL", repo: "Next.JS", rest: "canary/packages" }, { owner: "vercel", repo: "next.js" })).toBe(
      "/vercel/next.js/tree/canary/packages",
    );
  });
  it("knows SHAs and our own pages", () => {
    expect(isShaLike("abc1234")).toBe(true);
    expect(isShaLike("abc12")).toBe(false);
    expect(isShaLike("main")).toBe(false);
    expect(APP_PAGES.has("explore")).toBe(true);
    expect(APP_PAGES.has("docs")).toBe(false);
  });
});
