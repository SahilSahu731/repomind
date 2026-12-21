import { describe, expect, it } from "vitest";
import { checkChange, closestPaths, findFiles } from "../src/query/agent";
import { createIndex } from "../src/query/index";
import { analyzeTree } from "./helpers";

const TREE = {
  "package.json": { name: "shop", private: true, workspaces: ["packages/*"] },
  "packages/core/package.json": { name: "@shop/core", main: "src/index.ts" },
  "packages/core/src/index.ts": 'export * from "./money";\nexport * from "./authSession";\n',
  "packages/core/src/money.ts": "export const cents = (n: number) => n * 100;\n",
  "packages/core/src/authSession.ts": 'import "./tokens";\nexport const session = 1;\n',
  "packages/core/src/tokens.ts": 'import "./authSession";\nimport "./gone";\nexport const t = 1;\n',
  "packages/core/src/types.ts": "export type Id = string;\n",
  "packages/web/package.json": { name: "@shop/web", main: "src/app.ts", dependencies: { "@shop/core": "*" } },
  "packages/web/src/app.ts": 'import "./cart/useCart";\nimport "./checkout";\n',
  "packages/web/src/cart/useCart.ts":
    'import { cents } from "@shop/core";\nimport type { Id } from "../../../core/src/types";\nexport const useCart = cents;\n',
  "packages/web/src/checkout.ts":
    'import { session } from "@shop/core";\nimport "./cart/useCart";\nexport const c = session;\n',
  "packages/web/src/cart/useCart.test.ts": 'import "./useCart";\n',
};

describe("agent queries (RM-1808)", () => {
  it("suggests the closest paths for typos and partial paths", async () => {
    const graph = await analyzeTree(TREE);
    expect(closestPaths(graph, "src/cart/useCart.ts")[0]).toBe("packages/web/src/cart/useCart.ts");
    expect(closestPaths(graph, "packages/core/src/mony.ts")[0]).toBe("packages/core/src/money.ts");
    expect(closestPaths(graph, "authsesion")[0]).toBe("packages/core/src/authSession.ts");
    expect(closestPaths(graph, "zzzzzzzzzzzz")).toEqual([]);
  });

  it("finds files by name terms, file names first, tests last", async () => {
    const ix = createIndex(await analyzeTree(TREE));
    const cart = findFiles(ix, "which files handle the cart?");
    expect(cart.map((f) => f.path)).toEqual([
      "packages/web/src/cart/useCart.ts",
      "packages/web/src/cart/useCart.test.ts",
    ]);
    expect(findFiles(ix, "auth session")[0]).toMatchObject({
      path: "packages/core/src/authSession.ts",
      matched: ["auth", "session"],
    });
    expect(findFiles(ix, "the of")).toEqual([]);
    expect(findFiles(ix, "src", 3)).toHaveLength(3);
  });

  it("checks a change: blast radius, entry points, cycles, warnings", async () => {
    const ix = createIndex(await analyzeTree(TREE));
    const check = checkChange(ix, ["packages/core/src/money.ts"]);
    expect(check.files[0]).toMatchObject({
      path: "packages/core/src/money.ts",
      area: "packages/core",
      layer: 0,
    });
    expect(check.dependents.direct).toBe(1); // index.ts re-exports it
    expect(check.dependents.total).toBeGreaterThanOrEqual(4); // index → useCart, checkout → app, test
    expect(check.entryPoints.map((e) => e.path)).toContain("packages/web/src/app.ts");
    expect(check.byArea.map((a) => a.area)).toEqual(["packages/web", "packages/core"]);

    const cyc = checkChange(ix, ["packages/core/src/tokens.ts"]);
    expect(cyc.files[0]!.cycleWith).toEqual(["packages/core/src/authSession.ts"]);
    expect(cyc.files[0]!.unresolvedImports).toEqual(["./gone"]);
    expect(cyc.warnings.join("\n")).toMatch(/import cycle/);
    expect(cyc.warnings.join("\n")).toMatch(/unresolved imports: \.\/gone/);

    const del = checkChange(ix, ["packages/web/src/cart/useCart.ts"], { intent: "delete" });
    expect(del.warnings[0]).toMatch(/^Deleting packages\/web\/src\/cart\/useCart\.ts breaks 3 imports/);

    const types = checkChange(ix, ["packages/core/src/types.ts"]);
    expect(types.dependents.total).toBe(0);
    expect(types.dependents.typeOnlyExtra).toBeGreaterThan(0);
    expect(types.warnings.join("\n")).toMatch(/types only/);

    const unknown = checkChange(ix, ["packages/web/src/cart/useCrt.ts", "packages/web/src/new.ts"]);
    expect(unknown.unknown).toEqual([
      {
        path: "packages/web/src/cart/useCrt.ts",
        suggestions: expect.arrayContaining(["packages/web/src/cart/useCart.ts"]),
      },
      { path: "packages/web/src/new.ts", suggestions: expect.any(Array) },
    ]);
  });
});
