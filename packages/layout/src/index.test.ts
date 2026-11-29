import { describe, expect, it } from "vitest";
import { topLevelGroups } from "./index";

describe("@repomind/layout smoke", () => {
  it("groups files by top-level folder", () => {
    const files = [
      { path: "src/a.ts" },
      { path: "README.md" },
      { path: "src/b/c.ts" },
      { path: "test/x.ts" },
    ];
    expect(topLevelGroups({ files } as never)).toEqual([".", "src", "test"]);
  });
});
