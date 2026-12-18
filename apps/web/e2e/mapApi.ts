import type { Page, Route } from "@playwright/test";

/** A mocked `/-/api/v1` and fixture graph for map E2E tests (RM-0617). No database needed. */

export const SHA = "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678";
export const OWNER = "e2e-org";

const FILES = [
  ["src/app/layout.tsx", "source"],
  ["src/app/page.tsx", "source"],
  ["src/components/Button.tsx", "source"],
  ["src/components/Nav.tsx", "source"],
  ["src/lib/auth.ts", "source"],
  ["src/lib/db.ts", "source"],
  ["src/lib/util.ts", "source"],
  ["src/lib/<img src=x onerror=alert(1)>.ts", "source"],
  ["src/lib/auth.test.ts", "test"],
] as const;

/** The repository before a change: no Nav, a legacy helper, no cycle (compare tests, RM-1204). */
const OLD_FILES = [...FILES.filter(([p]) => p !== "src/components/Nav.tsx"), ["src/lib/legacy.ts", "source"]] as const;

export function fixtureGraph(version: "new" | "old" = "new") {
  const list: readonly (readonly [string, string])[] = version === "old" ? OLD_FILES : FILES;
  const files = [...list].sort(([a], [b]) => (a < b ? -1 : 1));
  const at = (p: string) => files.findIndex(([f]) => f === p);
  const edges = (
    [
      ["src/app/page.tsx", "src/components/Nav.tsx"],
      ["src/app/page.tsx", "src/lib/auth.ts"],
      ["src/app/layout.tsx", "src/components/Nav.tsx"],
      ["src/components/Nav.tsx", "src/components/Button.tsx"],
      ["src/lib/auth.ts", "src/lib/db.ts"],
      ["src/lib/db.ts", "src/lib/util.ts"],
      ["src/lib/util.ts", "src/lib/auth.ts"],
      ["src/lib/util.ts", "src/lib/<img src=x onerror=alert(1)>.ts"],
      ["src/lib/auth.test.ts", "src/lib/auth.ts"],
      ["src/lib/legacy.ts", "src/lib/util.ts"],
    ] as const
  )
    .filter(([a, b]) => at(a) >= 0 && at(b) >= 0)
    // Before the change, util.ts didn't import auth.ts: that import closes today's cycle.
    .filter(([a, b]) => version === "new" || !(a === "src/lib/util.ts" && b === "src/lib/auth.ts"))
    .map(([a, b]) => [at(a), at(b), 1])
    .sort((x, y) => x[0]! - y[0]! || x[1]! - y[1]!);
  return {
    format: "repomind-graph",
    version: 1,
    engine: { name: "@repomind/core", version: "0.0.0", compat: 2 },
    source: { kind: "github", owner: OWNER, repo: "demo", commitSha: SHA, analyzedAt: "2026-01-01T00:00:00.000Z" },
    summary: { files: files.length, sourceFiles: 8, edges: edges.length, packages: 1, cycles: 1, entryPoints: 2, loc: 120, languages: { ts: 9 }, frameworks: ["next"], truncated: false },
    files: files.map(([path, kind]) => ({ path, lang: "ts", kind, loc: 10, bytes: 100, flags: path.startsWith("src/app/") ? 1 : 0 })),
    packages: [{ name: "react", kind: "npm" }],
    edges,
    packageEdges: [[at("src/components/Button.tsx"), 0, 1]],
    workspaces: [],
    entryPoints: version === "old" ? [{ file: at("src/app/layout.tsx"), reasons: ["next-app"] }, { file: at("src/app/page.tsx"), reasons: ["next-app"] }] : [
      { file: at("src/app/layout.tsx"), reasons: ["next-app"] },
      { file: at("src/app/page.tsx"), reasons: ["next-app"] },
    ],
    cycles: version === "old" ? [] : [[at("src/lib/auth.ts"), at("src/lib/db.ts"), at("src/lib/util.ts")].sort((a, b) => a - b)],
    diagnostics: { unresolved: [], skipped: [], totals: {} },
  };
}

const STATS = {
  files: 9,
  sourceFiles: 8,
  edges: 9,
  packages: 1,
  cycles: 1,
  entryPoints: 2,
  loc: 120,
  languages: { ts: 9 },
  frameworks: ["next"],
  truncated: false,
  hotspots: [{ path: "src/lib/auth.ts", fanIn: 3 }],
  entryPointPaths: ["src/app/layout.tsx", "src/app/page.tsx"],
};

export const OLD_SHA = "0f9e8d7c6b5a49382716f5e4d3c2b1a098765432";

const snapshot = (id: string, status = "ready", error: { code: string; message: string } | null = null, commitSha = SHA, graphUrl = "/-/e2e/graph.json") => ({
  id,
  status,
  commitSha,
  engineCompat: 2,
  stats: status === "ready" ? STATS : null,
  graphUrl: status === "ready" ? graphUrl : null,
  error,
  finishedAt: null,
});

const repoStatus = (
  name: string,
  snap: ReturnType<typeof snapshot> | null,
  isPrivate = false,
  latestReady: ReturnType<typeof snapshot> | null = snap?.status === "ready" ? snap : null,
) => ({
  repository: { owner: OWNER, name, fullName: `${OWNER}/${name}`, isPrivate, defaultBranch: "main", description: "A fixture repo.", stars: 1, archived: false },
  ref: "main",
  commitSha: SHA,
  snapshot: snap,
  latestReady,
  job: null,
});

const json = (route: Route, status: number, body: unknown, headers: Record<string, string> = {}) =>
  route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });
const ok = (route: Route, data: unknown, status = 200) => json(route, status, { success: true, data });
const fail = (route: Route, status: number, code: string, headers: Record<string, string> = {}) =>
  json(route, status, { success: false, error: { code, message: code } }, headers);

const SNAP_ID = "11111111-1111-4111-8111-111111111111";
const JOB_ID = "22222222-2222-4222-8222-222222222222";
const OLD_SNAP_ID = "33333333-3333-4333-8333-333333333333";
const STALE_JOB_ID = "44444444-4444-4444-8444-444444444444";

/** Routes: demo (ready), slow (analyzing → ready), stale (old map while updating), and one repo per error code. */
export async function mockApi(page: Page) {
  let slowPolls = 0;
  let stalePolls = 0;
  await page.route("**/-/e2e/graph.json", (route) => json(route, 200, fixtureGraph()));
  await page.route("**/-/e2e/graph-old.json", (route) => json(route, 200, fixtureGraph("old")));
  await page.route("https://raw.githubusercontent.com/**", (route) =>
    route.fulfill({ status: 200, contentType: "text/plain", body: 'import { db } from "./db";\nexport const user = "<script>alert(1)</script>";\n' }),
  );
  await page.route("**/-/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const method = route.request().method();
    const parts = url.pathname.split("/").slice(4); // after /-/api/v1
    if (parts[0] === "jobs" && parts[1] === STALE_JOB_ID) {
      stalePolls++;
      const done = stalePolls >= 3;
      return ok(route, { id: STALE_JOB_ID, kind: "analyze", status: done ? "succeeded" : "running", queuePosition: null, progress: done ? null : { step: "parse", done: 10, total: 120, startedAt: new Date().toISOString() }, error: null, snapshotId: SNAP_ID });
    }
    if (parts[0] === "jobs") {
      slowPolls++;
      return ok(route, {
        id: JOB_ID,
        kind: "analyze",
        status: slowPolls >= 3 ? "succeeded" : slowPolls >= 2 ? "running" : "queued",
        queuePosition: slowPolls < 2 ? 2 : null,
        progress: slowPolls >= 2 ? { step: "parse", done: 40, total: 120, startedAt: new Date().toISOString() } : null,
        error: null,
        snapshotId: SNAP_ID,
      });
    }
    const name = parts[2] ?? "";
    const isEnsure = parts[3] === "snapshots" && method === "POST";
    switch (name) {
      case "demo":
        return isEnsure ? ok(route, { snapshot: snapshot(SNAP_ID), job: null }) : ok(route, repoStatus(name, snapshot(SNAP_ID)));
      case "slow":
        if (isEnsure) return ok(route, { snapshot: snapshot(SNAP_ID, "queued"), job: { id: JOB_ID, kind: "analyze", status: "queued", queuePosition: 2, progress: null, error: null, snapshotId: SNAP_ID } }, 202);
        return ok(route, repoStatus(name, slowPolls >= 3 ? snapshot(SNAP_ID) : null));
      case "stale": {
        const old = snapshot(OLD_SNAP_ID, "ready", null, OLD_SHA);
        const job = { id: STALE_JOB_ID, kind: "analyze", status: "running", queuePosition: null, progress: null, error: null, snapshotId: SNAP_ID };
        if (isEnsure) return ok(route, { snapshot: snapshot(SNAP_ID, "running"), job }, 202);
        return stalePolls >= 3 ? ok(route, repoStatus(name, snapshot(SNAP_ID))) : ok(route, repoStatus(name, snapshot(SNAP_ID, "running"), false, old));
      }
      // Two versions (RM-1204): `v1` and OLD_SHA are before the change, anything else after; `nope` doesn't exist.
      case "evolving": {
        const ref = url.searchParams.get("ref") ?? (isEnsure ? (JSON.parse(route.request().postData() || "{}") as { ref?: string }).ref ?? "" : "");
        if (ref === "nope") return fail(route, 404, "REF_NOT_FOUND");
        const snap = ref === "v1" || ref === OLD_SHA ? snapshot(OLD_SNAP_ID, "ready", null, OLD_SHA, "/-/e2e/graph-old.json") : snapshot(SNAP_ID);
        return isEnsure ? ok(route, { snapshot: snap, job: null }) : ok(route, repoStatus(name, snap));
      }
      case "missing":
        return fail(route, 404, "REPO_NOT_FOUND");
      case "secret":
        return fail(route, 403, "REPO_PRIVATE");
      case "huge":
        return ok(route, repoStatus(name, snapshot(SNAP_ID, "failed", { code: "REPO_TOO_LARGE", message: "too large" })));
      case "rust":
        return ok(route, repoStatus(name, snapshot(SNAP_ID, "failed", { code: "LANGUAGE_UNSUPPORTED", message: "no js" })));
      case "empty":
        return ok(route, repoStatus(name, snapshot(SNAP_ID, "failed", { code: "REPO_EMPTY", message: "empty" })));
      case "broken":
        return ok(route, repoStatus(name, snapshot(SNAP_ID, "failed", { code: "ANALYSIS_FAILED", message: "boom" })));
      case "busy":
        if (isEnsure) return fail(route, 429, "RATE_LIMITED", { "Retry-After": "90" });
        return ok(route, repoStatus(name, null));
      default:
        return fail(route, 404, "REPO_NOT_FOUND");
    }
  });
}
