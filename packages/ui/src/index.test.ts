import { describe, expect, it } from "vitest";
import { tokens } from "./index";

describe("@repomind/ui smoke", () => {
  it("exposes design tokens", () => {
    expect(tokens.space[4]).toBe("16px");
  });
});
