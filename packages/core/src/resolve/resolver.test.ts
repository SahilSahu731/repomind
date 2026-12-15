import { afterAll, describe, expect, it } from "vitest";
import { makeTree } from "../../test/helpers";
import { discoverFiles } from "../discovery/discover";
import { buildProjectContext } from "../project/context";
import { Resolver, resolveExportsTarget, splitPackageSpecifier } from "./resolver";

const cleanups: Array<() => void> = [];
afterAll(() => cleanups.forEach((c) => c()));

async function resolverFor(files: Record<string, string | object>, aliases?: Record<string, string>) {
  const { root, cleanup } = makeTree(files);
  cleanups.push(cleanup);
  const discovered = await discoverFiles({ root, maxFiles: 10_000 });
  const ctx = buildProjectContext({
    root,
    files: discovered.files.map((f) => f.path),
    dirs: discovered.dirs,
    analysis: aliases ? { aliases } : {},
  });
  return { resolver: new Resolver(ctx), ctx };
}

const show = (r: ReturnType<Resolver["resolve"]>): string =>
  r.kind === "file" ? r.path : r.kind === "package" ? `${r.pkgKind}:${r.name}` : r.code;

describe("Resolver (05 §3.6)", async () => {
  const { resolver, ctx } = await resolverFor({
    "package.json": { name: "root", private: true, workspaces: ["packages/*"] },
    "tsconfig.json": {
      compilerOptions: {
        baseUrl: ".",
        paths: {
          "@/*": ["src/*"],
          "@multi/*": ["src/first/*", "src/second/*"],
          "@exact": ["src/exact.ts"],
          "@lib/deep/*": ["src/deep/*"],
          "@lib/*": ["src/lib/*"],
          "@missing/*": ["nowhere/*"],
        },
      },
    },
    "src/main.ts": "",
    "src/util.ts": "",
    "src/esm.mts": "",
    "src/types.d.ts": "",
    "src/dir/index.tsx": "",
    "src/localpkg/package.json": { main: "./entry.js" },
    "src/localpkg/entry.ts": "",
    "src/first/a.ts": "",
    "src/second/b.ts": "",
    "src/exact.ts": "",
    "src/deep/x.ts": "",
    "src/lib/x.ts": "",
    "src/data.json": "{}",
    "src/style.css": "",
    "packages/ui/package.json": {
      name: "@acme/ui",
      exports: {
        ".": { types: "./dist/index.d.ts", import: "./dist/index.mjs" },
        "./button": "./dist/button.js",
        "./named": { types: "./dist/named.d.ts", import: "./dist/named.js" },
        "./gone": "./src/gone.ts",
        "./icons/*": "./src/icons/*.tsx",
      },
    },
    "packages/ui/src/index.ts": "",
    "packages/ui/src/button.tsx": "",
    "packages/ui/src/icons/star.tsx": "",
    "packages/broken/package.json": { name: "broken", main: "dist/missing.js" },
    "packages/plain/package.json": { name: "plain" },
    "packages/plain/index.js": "",
    "packages/plain/lib/helper.js": "",
    "packages/node/package.json": {
      name: "node-imports",
      imports: { "#internal/*": "./src/internal/*.ts", "#dep": "zod" },
    },
    "packages/node/src/internal/a.ts": "",
    "packages/node/src/index.ts": "",
  });
  const r = (spec: string, from = "src/main.ts") => show(resolver.resolve(spec, from));

  it.each([
    ["node:fs", "builtin:node:fs"],
    ["fs", "builtin:node:fs"],
    ["fs/promises", "builtin:node:fs"],
    ["util/thing", "npm:util"],
    ["node:test", "builtin:node:test"],
    ["https://esm.sh/react", "url:https://esm.sh/react"],
    ["npm:zod@4", "url:npm:zod@4"],
    ["./util", "src/util.ts"],
    ["./util.js", "src/util.ts"],
    ["./esm.mjs", "src/esm.mts"],
    ["./types", "src/types.d.ts"],
    ["./dir", "src/dir/index.tsx"],
    ["./localpkg", "src/localpkg/entry.ts"],
    ["./data.json", "src/data.json"],
    ["./style.css", "src/style.css"],
    ["./nope", "UNRESOLVED_RELATIVE"],
    ["../../../etc/passwd", "UNRESOLVED_RELATIVE"],
    ["@/util", "src/util.ts"],
    ["@multi/b", "src/second/b.ts"],
    ["@exact", "src/exact.ts"],
    ["@lib/deep/x", "src/deep/x.ts"],
    ["@missing/x", "UNRESOLVED_ALIAS"],
    ["src/util", "src/util.ts"],
    ["@acme/ui", "packages/ui/src/index.ts"],
    ["@acme/ui/button", "packages/ui/src/button.tsx"],
    ["@acme/ui/icons/star", "packages/ui/src/icons/star.tsx"],
    ["@acme/ui/not-exported", "UNRESOLVED_WORKSPACE"],
    ["broken", "BUILT_WORKSPACE_ENTRY"],
    ["@acme/ui/named", "BUILT_WORKSPACE_ENTRY"],
    ["@acme/ui/gone", "UNRESOLVED_WORKSPACE"],
    ["plain", "packages/plain/index.js"],
    ["plain/lib/helper", "packages/plain/lib/helper.js"],
    ["react", "npm:react"],
    ["@tanstack/react-query/devtools", "npm:@tanstack/react-query"],
    ["~/thing", "UNRESOLVED_ALIAS"],
  ])("%s → %s", (spec, expected) => {
    expect(r(spec)).toBe(expected);
  });

  it("honors tsconfig customConditions and maps root-level build output to src/", async () => {
    const { resolver: custom } = await resolverFor({
      "package.json": { workspaces: ["packages/*"] },
      "packages/lib/package.json": {
        name: "lib",
        exports: {
          ".": { "@lib/source": "./src/index.ts", import: "./index.js" },
          "./v4": { import: "./v4/index.js" },
        },
      },
      "packages/lib/src/index.ts": "",
      "packages/lib/src/v4/index.ts": "",
      "apps/a/tsconfig.json": { compilerOptions: { customConditions: ["@lib/source"] } },
      "apps/a/main.ts": "",
      "apps/b/main.ts": "",
    });
    expect(show(custom.resolve("lib", "apps/a/main.ts"))).toBe("packages/lib/src/index.ts");
    expect(show(custom.resolve("lib/v4", "apps/b/main.ts"))).toBe("packages/lib/src/v4/index.ts");
    expect(show(custom.resolve("lib", "apps/b/main.ts"))).toBe("packages/lib/src/index.ts");
  });

  it("resolves a package importing itself by name", async () => {
    const { resolver: self } = await resolverFor({
      "package.json": { name: "my-lib", main: "lib/index.js" },
      "lib/index.js": "",
      "examples/a.js": "",
    });
    expect(show(self.resolve("my-lib", "examples/a.js"))).toBe("lib/index.js");
  });

  it("resolves package.json subpath imports", () => {
    expect(r("#internal/a", "packages/node/src/index.ts")).toBe("packages/node/src/internal/a.ts");
    expect(r("#dep", "packages/node/src/index.ts")).toBe("npm:zod");
    expect(r("#nope", "packages/node/src/index.ts")).toBe("UNRESOLVED_ALIAS");
    expect(r("#nope")).toBe("UNRESOLVED_ALIAS");
  });

  it("never returns a path outside the root", () => {
    for (const spec of ["../x", "../../x", "/../../x", "@/../../x"]) {
      const res = resolver.resolve(spec, "src/main.ts");
      if (res.kind === "file") expect(res.path.startsWith("..")).toBe(false);
    }
  });

  it("applies .repomind.yml aliases after tsconfig paths", async () => {
    const { resolver: aliased } = await resolverFor(
      { "src/assets/icon.svg": "", "src/a.ts": "" },
      { "~icons": "src/assets", "@": "src" },
    );
    expect(show(aliased.resolve("~icons/icon.svg", "src/a.ts"))).toBe("src/assets/icon.svg");
    expect(show(aliased.resolve("@/a", "src/a.ts"))).toBe("src/a.ts");
    expect(show(aliased.resolve("~icons/none.svg", "src/a.ts"))).toBe("UNRESOLVED_ALIAS");
  });

  it("finds workspaces", () => {
    expect(ctx.workspaces.map((w) => w.name)).toEqual(["broken", "node-imports", "plain", "@acme/ui"]);
  });
});

describe("helpers", () => {
  it("splits package specifiers", () => {
    expect(splitPackageSpecifier("@a/b/c/d")).toEqual(["@a/b", "./c/d"]);
    expect(splitPackageSpecifier("react")).toEqual(["react", "."]);
    expect(splitPackageSpecifier("@/x")).toBeNull();
  });

  it("resolves exports maps with conditions, patterns, and arrays", () => {
    const map = {
      ".": [{ import: { types: "./a.d.ts", default: "./a.mjs" } }, "./a.cjs"],
      "./x/*": { source: "./src/x/*.ts", default: "./dist/x/*.js" },
      "./y/*.js": "./y/*.js",
    };
    // "types" comes before "default" (05 §3.6), matching what TypeScript picks.
    expect(resolveExportsTarget(map, ".")).toBe("./a.d.ts");
    expect(resolveExportsTarget(map, "./x/deep/file")).toBe("./src/x/deep/file.ts");
    expect(resolveExportsTarget(map, "./y/z.js")).toBe("./y/z.js");
    expect(resolveExportsTarget("./only.js", ".")).toBe("./only.js");
    expect(resolveExportsTarget({ import: "./i.js", require: "./r.js" }, ".")).toBe("./i.js");
    expect(resolveExportsTarget(map, "./missing")).toBeNull();
  });
});
