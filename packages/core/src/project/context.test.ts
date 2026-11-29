import { afterAll, describe, expect, it } from "vitest";
import { makeTree } from "../../test/helpers";
import { parseConfig } from "../config/loadConfig";
import { discoverFiles } from "../discovery/discover";
import { buildProjectContext, detectFrameworks } from "./context";
import { parseJsonc } from "./jsonc";

const cleanups: Array<() => void> = [];
afterAll(() => cleanups.forEach((c) => c()));
async function context(files: Record<string, string | object>) {
  const { root, cleanup } = makeTree(files);
  cleanups.push(cleanup);
  const d = await discoverFiles({ root, maxFiles: 10_000 });
  return buildProjectContext({ root, files: d.files.map((f) => f.path), dirs: d.dirs, analysis: {} });
}

describe("project context (05 §3.4)", () => {
  it("expands npm workspaces (array and object form) and skips nameless packages", async () => {
    const arr = await context({
      "package.json": { workspaces: ["packages/*"] },
      "packages/a/package.json": { name: "a" },
      "packages/b/package.json": {},
    });
    expect(arr.workspaces).toEqual([{ name: "a", dir: "packages/a" }]);
    const obj = await context({
      "package.json": { workspaces: { packages: ["libs/**"] } },
      "libs/x/y/package.json": { name: "xy" },
    });
    expect(obj.workspaces).toEqual([{ name: "xy", dir: "libs/x/y" }]);
  });

  it("expands pnpm-workspace.yaml with negations", async () => {
    const ctx = await context({
      "pnpm-workspace.yaml": "packages:\n  - 'apps/*'\n  - '!apps/skip'\n",
      "apps/a/package.json": { name: "a" },
      "apps/skip/package.json": { name: "skip" },
    });
    expect(ctx.workspaces.map((w) => w.name)).toEqual(["a"]);
  });

  it("follows tsconfig extends chains and resolves paths relative to their config", async () => {
    const ctx = await context({
      "tsconfig.base.json": '{ "compilerOptions": { "paths": { "@s/*": ["shared/*", "fallback/*"] } } }',
      "apps/web/tsconfig.json": '{ "extends": "../../tsconfig.base.json", "include": ["src"] }',
      "apps/web/src/a.ts": "",
      "apps/web/other/b.ts": "",
    });
    const cfg = ctx.tsconfigs.nearest("apps/web/src/a.ts")!;
    expect(cfg.path).toBe("apps/web/tsconfig.json");
    expect(cfg.paths[0]).toMatchObject({ key: "@s/*", targets: ["shared/*", "fallback/*"] });
    expect(cfg.covers("apps/web/src/a.ts")).toBe(true);
    expect(cfg.covers("apps/web/other/b.ts")).toBe(false);
    // No config covers other/b.ts, so the nearest one is used anyway.
    expect(ctx.tsconfigs.nearest("apps/web/other/b.ts")?.path).toBe("apps/web/tsconfig.json");
  });

  it("supports baseUrl without paths, and extends from a workspace package", async () => {
    const ctx = await context({
      "package.json": { workspaces: ["packages/*"] },
      "packages/tsconfig/package.json": { name: "@repo/tsconfig" },
      "packages/tsconfig/base.json": '{ "compilerOptions": { "baseUrl": "." } }',
      "packages/app/tsconfig.json":
        '{ "extends": "@repo/tsconfig/base.json", "compilerOptions": { "baseUrl": "src" } }',
      "packages/app/src/x.ts": "",
    });
    expect(ctx.tsconfigs.nearest("packages/app/src/x.ts")?.baseUrl).toBe("packages/app/src");
    expect(ctx.diagnostics).toEqual([]);
  });

  it("records TSCONFIG_EXTENDS_MISSING for targets outside the repo", async () => {
    const ctx = await context({
      "tsconfig.json": '{ "extends": "@tsconfig/strictest/tsconfig.json" }',
      "a.ts": "",
    });
    expect(ctx.diagnostics).toEqual([
      {
        code: "TSCONFIG_EXTENDS_MISSING",
        path: "tsconfig.json",
        detail: "@tsconfig/strictest/tsconfig.json",
      },
    ]);
    expect(ctx.tsconfigs.nearest("a.ts")?.path).toBe("tsconfig.json");
  });

  it("follows solution-style references (Vite)", async () => {
    const ctx = await context({
      "tsconfig.json": {
        files: [],
        references: [{ path: "./tsconfig.app.json" }, { path: "./tsconfig.node.json" }],
      },
      "tsconfig.app.json": { compilerOptions: { paths: { "@/*": ["./src/*"] } }, include: ["src"] },
      "tsconfig.node.json": { include: ["vite.config.ts"] },
      "src/main.ts": "",
      "vite.config.ts": "",
    });
    expect(ctx.tsconfigs.nearest("src/main.ts")?.path).toBe("tsconfig.app.json");
    expect(ctx.tsconfigs.nearest("vite.config.ts")?.path).toBe("tsconfig.node.json");
  });

  it("detects frameworks from dependencies", () => {
    expect(
      detectFrameworks({
        dependencies: { next: "1", "react-dom": "1", "@remix-run/node": "1", hono: "1" },
        devDependencies: { vite: "1", "@nestjs/core": "1" },
      }),
    ).toEqual(["hono", "nestjs", "next", "react", "react-router", "vite"]);
  });

  it("parses JSONC with comments, trailing commas, and comment-like strings", () => {
    expect(parseJsonc('{ // c\n "a": "http://x", /* b */ "c": [1, 2,], }')).toEqual({
      a: "http://x",
      c: [1, 2],
    });
    expect(parseJsonc("{ nope")).toBeUndefined();
  });
});

describe(".repomind.yml analysis section", () => {
  it("accepts a valid config", () => {
    const { config, diagnostics } = parseConfig(
      'version: 1\nanalysis:\n  exclude: ["**/fixtures/**"]\n  aliases:\n    "@": src\n  entryPoints: [src/worker.ts]\nrules: []\n',
    );
    expect(diagnostics).toEqual([]);
    expect(config.analysis).toEqual({
      exclude: ["**/fixtures/**"],
      aliases: { "@": "src" },
      entryPoints: ["src/worker.ts"],
    });
  });

  it("reports CONFIG_INVALID with line numbers and drops the invalid section", () => {
    const { config, diagnostics } = parseConfig("version: 1\nanalysis:\n  exclude: 5\n  unknownKey: true\n");
    expect(config.analysis).toBeUndefined();
    expect(diagnostics.map((d) => [d.code, d.line])).toEqual([
      ["CONFIG_INVALID", 3],
      ["CONFIG_INVALID", 4],
    ]);
  });

  it("reports YAML syntax errors", () => {
    const { diagnostics } = parseConfig("analysis:\n  exclude: [unclosed\n");
    expect(diagnostics[0]).toMatchObject({ code: "CONFIG_INVALID" });
    expect(diagnostics[0]!.line).toBeGreaterThan(0);
  });
});
