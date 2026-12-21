import { describe, expect, it } from "vitest";
import { classify, hasGeneratedHeader, languageOf } from "./classify";

const kind = (path: string, extra: Partial<Parameters<typeof classify>[0]> = {}) =>
  classify({
    path,
    projectDir: "",
    linguistGenerated: false,
    generatedHeader: false,
    asset: false,
    ...extra,
  });

describe("classify (05 §3.3)", () => {
  it.each([
    ["src/a.ts", "source"],
    ["src/test-utils.ts", "source"],
    ["src/contest/x.ts", "source"],
    ["src/__generated__/schema.ts", "generated"],
    ["src/api.generated.ts", "generated"],
    ["src/generated/client.ts", "generated"],
    ["src/types.d.ts", "types"],
    ["src/types.d.mts", "types"],
    ["src/a.test.ts", "test"],
    ["src/a.spec.tsx", "test"],
    ["src/__tests__/a.ts", "test"],
    ["src/__mocks__/fs.ts", "test"],
    ["test/setup.ts", "test"],
    ["e2e/home.spec.ts", "test"],
    ["cypress/support/e2e.ts", "test"],
    ["playwright/fixtures.ts", "test"],
    ["src/Button.stories.tsx", "story"],
    [".storybook/preview.tsx", "story"],
    ["vite.config.ts", "config"],
    ["eslint.config.mjs", "config"],
    ["next.config.ts", "config"],
    ["src/vite.config.ts", "source"],
  ])("%s → %s", (path, expected) => {
    expect(kind(path)).toBe(expected);
  });

  it("applies package-level rules inside workspaces", () => {
    expect(kind("packages/ui/test/a.ts", { projectDir: "packages/ui" })).toBe("test");
    expect(kind("packages/ui/vitest.config.ts", { projectDir: "packages/ui" })).toBe("config");
    expect(kind("packages/ui/src/vitest.config.ts", { projectDir: "packages/ui" })).toBe("source");
  });

  it("puts generated before everything, and assets after tests/stories", () => {
    expect(kind("src/a.test.ts", { linguistGenerated: true })).toBe("generated");
    expect(kind("src/a.ts", { generatedHeader: true })).toBe("generated");
    expect(kind("src/logo.svg", { asset: true })).toBe("asset");
  });

  it("maps languages by extension", () => {
    expect(
      [
        ".ts",
        ".mts",
        ".cts",
        ".tsx",
        ".js",
        ".mjs",
        ".cjs",
        ".jsx",
        ".json",
        ".css",
        ".scss",
        ".py",
        ".svg",
      ].map((e) => languageOf(`a${e}`)),
    ).toEqual(["ts", "ts", "ts", "tsx", "js", "js", "js", "jsx", "json", "css", "css", "py", "asset"]);
  });

  it("detects generated headers in the first 5 lines only", () => {
    expect(hasGeneratedHeader("// @generated\nx")).toBe(true);
    expect(hasGeneratedHeader("1\n2\n3\n4\n5\n// @generated")).toBe(false);
  });
});
