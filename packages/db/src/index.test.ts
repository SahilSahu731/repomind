import { describe, expect, it } from "vitest";
import { isJobKind } from "./index";

describe("@repomind/db smoke", () => {
  it("recognizes job kinds", () => {
    expect(isJobKind("snapshot")).toBe(true);
    expect(isJobKind("analyze-with-ai")).toBe(false);
  });
});
