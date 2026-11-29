import { describe, expect, it } from "vitest";
import { pickViewerParams } from "./index";

describe("@repomind/viewer smoke", () => {
  it("ignores unknown params", () => {
    expect(pickViewerParams(new URLSearchParams("focus=src/a.ts&utm_source=x"))).toEqual({
      focus: "src/a.ts",
    });
  });
});
