import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { EnsureSnapshotInput, Repository, Snapshot } from "@repomind/db";
import type { RepoGraph } from "@repomind/core/graph";
import { GitHubError, type GitHubRepository } from "@repomind/github/server";
import { memoryLimiter, type Limiter } from "@/lib/apiV1/limits";
import { createEmbedHandlers, etagMatches, PENDING_CACHE_CONTROL, READY_CACHE_CONTROL, relativeDay } from "./handlers";
import { LoadCache } from "./lru";
import { badgeSearch, DEFAULT_EMBED, embedSearch, parseBadgeQuery, parseEmbedQuery, snippets } from "./options";
import { createEmbedService, HEAD_CHECK_WINDOW_MS, type EmbedDeps } from "./service";

vi.mock("@/lib/env", () => ({ env: { NEXTAUTH_SECRET: "s".repeat(40) } }));

/** S09: embeds and badges (RM-0901, RM-0902, RM-0903, RM-0906). */

const OLD = "a".repeat(40);
const NEW = "b".repeat(40);
const REPO_ID = "11111111-1111-4111-8111-111111111111";
const CAMO = "github-camo (4f1c2d3e)";
const T0 = new Date("2026-12-15T12:00:00Z");

const repo = (over: Partial<Repository> = {}): Repository =>
  ({ id: REPO_ID, githubRepoId: 1, owner: "Acme", name: "widgets", isPrivate: false, defaultBranch: "main", blockedReason: null, headSha: OLD, headCheckedAt: T0, metadataSyncedAt: T0, ...over }) as Repository;
const snap = (sha = OLD, over: Partial<Snapshot> = {}): Snapshot =>
  ({
    id: `22222222-2222-4222-8222-${sha.slice(0, 12)}`,
    repositoryId: REPO_ID,
    commitSha: sha,
    engineCompat: 3,
    status: "ready",
    errorCode: null,
    stats: { files: 2431, cycles: 3, packages: 312 },
    artifactKey: `g/3/1/${sha}.json`,
    artifactBytes: 100,
    commitDate: new Date(T0.getTime() - 2 * 86_400_000),
    finishedAt: T0,
    ...over,
  }) as Snapshot;

function graph(paths: string[]): RepoGraph {
  return {
    format: "repomind-graph",
    version: 1,
    engine: { name: "@repomind/core", version: "0", compat: 3 },
    source: { kind: "local", analyzedAt: "" },
    summary: {},
    files: paths.map((path) => ({ path, lang: "ts", kind: "source", loc: 1, bytes: 1, flags: 0 })),
    packages: [],
    edges: paths.length > 1 ? [[0, 1, 1]] : [],
    packageEdges: [],
    workspaces: [],
    entryPoints: [],
    cycles: [],
    diagnostics: { unresolved: [], skipped: [], totals: {} },
  } as unknown as RepoGraph;
}

let s: {
  now: Date;
  repo: Repository | null;
  snapshots: Snapshot[];
  latest: string | null;
  refs: Map<string, { commitSha: string; resolvedAt: Date }>;
  github: { head: string; repo: GitHubRepository | Error; resolveCalls: number; repoCalls: number; delay?: Promise<void> };
  ensured: EnsureSnapshotInput[];
  deferred: Array<() => Promise<void>>;
  graphLoads: number;
  paths: string[];
  down: boolean;
};
let handlers: ReturnType<typeof createEmbedHandlers>;
let limiter: Limiter;

function deps(): EmbedDeps {
  if (s.down) throw Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:5432"), { code: "ECONNREFUSED" });
  return {
    limiter,
    now: () => s.now,
    defer: (w) => void s.deferred.push(w),
    startDeadlineMs: 50,
    store: {
      getStoredRef: async (_id, ref) => s.refs.get(ref) ?? null,
      claimHeadCheck: async (_id, windowMs, now) => {
        const at = s.repo!.headCheckedAt;
        if (at && now.getTime() - at.getTime() < windowMs) return false;
        s.repo = { ...s.repo!, headCheckedAt: now };
        return true;
      },
      setHead: async (_id, sha) => void (s.repo = { ...s.repo!, headSha: sha }),
      setLatest: async (_id, id) => void (s.latest = id),
      expireMetadata: async () => void (s.repo = { ...s.repo!, metadataSyncedAt: null }),
    },
    api: {
      compat: 3,
      analysisEnabled: true,
      graphUrl: () => "https://cdn.example/g.json",
      now: () => s.now,
      github: {
        resolveRef: async (_o, _r, ref) => {
          s.github.resolveCalls++;
          if (s.github.repo instanceof Error) throw s.github.repo;
          if (ref === "nope") throw new GitHubError("REF_NOT_FOUND", "no such ref");
          return { commitSha: s.github.head, ref: ref || "HEAD", kind: "branch", name: ref, path: "" };
        },
        getRepository: async () => {
          s.github.repoCalls++;
          await s.github.delay;
          if (s.github.repo instanceof Error) throw s.github.repo;
          return s.github.repo;
        },
      },
      store: {
        findRepository: async () => s.repo,
        getRepositoryById: async () => s.repo,
        saveRepositoryMeta: async (m) => (s.repo = repo({ isPrivate: m.isPrivate, metadataSyncedAt: s.now, headCheckedAt: s.repo?.headCheckedAt ?? null })),
        getCachedRef: async (_id, ref) => s.refs.get(ref)?.commitSha ?? null,
        putRef: async (_id, ref, commitSha) => void s.refs.set(ref, { commitSha, resolvedAt: s.now }),
        getSnapshot: async (_id, sha) => s.snapshots.find((x) => x.commitSha === sha) ?? null,
        getLatestReady: async () => s.snapshots.find((x) => x.id === s.latest && x.status === "ready") ?? null,
        getSnapshotById: async (id) => s.snapshots.find((x) => x.id === id) ?? null,
        ensureSnapshotRow: async (input) => {
          s.ensured.push(input);
          const existing = s.snapshots.find((x) => x.commitSha === input.commitSha);
          if (existing?.status === "ready") return { state: "ready", snapshot: existing, created: false };
          const snapshot = existing ?? snap(input.commitSha, { status: "queued" });
          if (!existing) s.snapshots.push(snapshot);
          return { state: "pending", snapshot, job: { id: "j", status: "queued" } as never, created: !existing };
        },
        getJob: async () => null,
        getActiveSnapshotJob: async () => null,
        queuePosition: async () => null,
      },
    },
  };
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  limiter = memoryLimiter(() => s.now.getTime());
  s = {
    now: T0,
    repo: repo(),
    snapshots: [snap()],
    latest: snap().id,
    refs: new Map(),
    github: { head: OLD, repo: { githubRepoId: 1, owner: "Acme", name: "widgets", isPrivate: false } as GitHubRepository, resolveCalls: 0, repoCalls: 0 },
    ensured: [],
    deferred: [],
    graphLoads: 0,
    paths: ["src/a.ts", "src/b.ts"],
    down: false,
  };
  handlers = createEmbedHandlers({
    resolve: createEmbedService(deps),
    getGraph: async () => {
      s.graphLoads++;
      return graph(s.paths);
    },
    limiter,
    siteHost: "repomind.dev",
    now: () => s.now,
  });
});

const call = (kind: "embed" | "badge", query = "", headers: Record<string, string> = {}, owner = "acme", name = "widgets") =>
  handlers[kind](new NextRequest(`http://localhost/${owner}/${name}/${kind}.svg${query}`, { headers: { "user-agent": CAMO, "x-real-ip": "1.1.1.1", ...headers } }), {
    params: Promise.resolve({ owner, repo: name }),
  });
const runDeferred = async () => {
  for (const work of s.deferred.splice(0)) await work();
};
const later = (ms: number) => (s.now = new Date(s.now.getTime() + ms));
const expectLockedDown = (res: Response) => {
  expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; style-src 'unsafe-inline'");
  expect(res.headers.get("x-content-type-options")).toBe("nosniff");
};

describe("GET embed.svg", () => {
  it("draws the latest map without asking GitHub anything", async () => {
    const res = await call("embed");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("image/svg+xml");
    expect(res.headers.get("cache-control")).toBe(READY_CACHE_CONTROL);
    expect(res.headers.get("x-repomind-state")).toBe("ready");
    expectLockedDown(res);
    const svg = await res.text();
    expect(svg).toContain("repomind.dev · aaaaaaa · 2 days ago");
    expect(svg).toContain("Architecture map of Acme/widgets");
    expect([s.github.resolveCalls, s.github.repoCalls, s.ensured.length]).toEqual([0, 0, 0]);
  });

  it("answers 304 to a matching ETag without loading the graph", async () => {
    const etag = (await call("embed")).headers.get("etag")!;
    s.graphLoads = 0;
    for (const value of [etag, `W/${etag}`, `"x", ${etag}`]) {
      const res = await call("embed", "", { "if-none-match": value });
      expect(res.status).toBe(304);
      expect(await res.text()).toBe("");
      expect(res.headers.get("etag")).toBe(etag);
      expect(res.headers.get("cache-control")).toBe(READY_CACHE_CONTROL);
      expectLockedDown(res);
    }
    expect(s.graphLoads).toBe(0);
    expect((await call("embed", "?theme=dark", { "if-none-match": etag })).status).toBe(200);
    expect((await call("embed", "?v=2", { "if-none-match": etag })).status).toBe(304);
    later(86_400_000); // The footer's "2 days ago" changed, so the picture did.
    s.repo = repo({ metadataSyncedAt: s.now, headCheckedAt: s.now });
    expect((await call("embed", "", { "if-none-match": etag })).status).toBe(200);
  });

  it("loads a graph once for many pictures", async () => {
    await Promise.all(["", "?theme=dark", "?theme=light", "?width=600"].map((q) => call("embed", q)));
    expect(s.graphLoads).toBe(1);
  });

  it("validates every option", async () => {
    for (const q of ["theme=blue", "width=399", "width=1201", "width=8e2", "depth=0", "depth=9", "hide=everything", "focus=../x", "focus=a%00b"]) {
      const res = await call("embed", `?${q}`);
      expect(res.status, q).toBe(400);
      expect(res.headers.get("cache-control")).toBe(PENDING_CACHE_CONTROL);
      expectLockedDown(res);
      expect(await res.text()).toContain("wrong option");
    }
    for (const q of ["ref=a..b", "ref=%20x", "ref=-%5Bx"]) expect((await call("embed", `?${q}`)).headers.get("x-repomind-state"), q).toBe("unavailable");
  });

  it("says when the focus folder doesn't exist", async () => {
    const res = await call("embed", "?focus=lib/%3Cscript%3E");
    expect(res.headers.get("x-repomind-state")).toBe("unavailable");
    const svg = await res.text();
    expect(svg).toContain("Folder not found");
    expect(svg).not.toContain("<script");
  });

  it("limits how many new pictures one address can ask for, but not cached ones", async () => {
    const statuses = [];
    for (let w = 400; w <= 701; w++) statuses.push((await call("embed", `?width=${w}`)).status);
    expect(statuses.filter((x) => x === 200)).toHaveLength(300);
    expect(statuses.at(-1)).toBe(429);
    expect((await call("embed", "?width=701")).headers.get("cache-control")).toBe("no-store");
    expect((await call("embed", "?width=700")).status).not.toBe(503);
    expect((await call("embed", "?width=699")).status).toBe(200);
  });

  it("escapes hostile names", async () => {
    s.paths = ['src/<script>alert(1)</script>.ts', "src/\"'&\u0007.ts", `${"x".repeat(500)}/y.ts`];
    const svg = await (await call("embed")).text();
    expect(svg).not.toMatch(/<script|\son\w+=|foreignObject|\u0007/i);
  });
});

describe("no map yet", () => {
  beforeEach(() => {
    s.repo = null;
    s.snapshots = [];
    s.latest = null;
  });

  it("shows a placeholder and starts one analysis at embed priority", async () => {
    const res = await call("embed");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(PENDING_CACHE_CONTROL);
    expect(res.headers.get("etag")).toBeNull();
    expectLockedDown(res);
    expect(await res.text()).toContain("Map is being generated");
    expect(s.ensured).toHaveLength(1);
    expect(s.ensured[0]).toMatchObject({ commitSha: OLD, priority: 40, reason: "embed" });
    await call("embed");
    expect(s.ensured).toHaveLength(1);

    s.snapshots = [snap()];
    s.latest = snap().id;
    expect((await call("embed")).headers.get("x-repomind-state")).toBe("ready");
  });

  it("doesn't start analyses for crawlers", async () => {
    const res = await call("embed", "", { "user-agent": "Googlebot/2.1" });
    expect(res.headers.get("x-repomind-state")).toBe("pending");
    expect([s.github.repoCalls, s.ensured.length]).toEqual([0, 0]);
  });

  it("stops asking GitHub about new repositories past the limit", async () => {
    s.github.repo = new GitHubError("REPO_NOT_FOUND", "gone");
    for (let i = 0; i < 320; i++) await call("embed", "", {}, "acme", `r${i}`);
    expect(s.github.repoCalls).toBe(300);
  });

  it("remembers that a repository doesn't exist", async () => {
    s.github.repo = new GitHubError("REPO_NOT_FOUND", "gone");
    for (let i = 0; i < 3; i++) expect((await call("embed")).headers.get("x-repomind-state")).toBe("unavailable");
    expect(s.github.repoCalls).toBe(1);
  });

  it("doesn't keep the reader waiting on a slow GitHub, and finishes afterwards", async () => {
    let release = () => {};
    s.github.delay = new Promise((r) => (release = r));
    expect((await call("embed")).headers.get("x-repomind-state")).toBe("pending");
    expect(s.ensured).toHaveLength(0);
    release();
    await runDeferred();
    expect(s.ensured).toHaveLength(1);
  });

  it("shows the placeholder while GitHub is down", async () => {
    s.github.repo = new GitHubError("UPSTREAM_UNAVAILABLE", "503");
    expect((await call("embed")).headers.get("x-repomind-state")).toBe("pending");
  });
});

describe("private, blocked, and missing repositories", () => {
  it("all give the same neutral picture", async () => {
    const bodies = new Set<string>();
    for (const r of [repo({ isPrivate: true }), repo({ blockedReason: "dmca" })]) {
      s.repo = r;
      const res = await call("embed");
      expect(res.status).toBe(200);
      expect(res.headers.get("x-repomind-state")).toBe("unavailable");
      expectLockedDown(res);
      bodies.add(await res.text());
      expect(await (await call("badge")).text()).toContain("not available");
    }
    s.repo = null;
    s.github.repo = new GitHubError("REPO_NOT_FOUND", "gone");
    bodies.add(await (await call("embed")).text());
    expect(bodies.size).toBe(1);
    expect(s.graphLoads).toBe(0);
  });

  it("stops showing a repository after it goes private", async () => {
    later(HEAD_CHECK_WINDOW_MS);
    s.github.repo = new GitHubError("REPO_NOT_FOUND", "gone");
    expect((await call("embed")).headers.get("x-repomind-state")).toBe("ready");
    await runDeferred();
    expect((await call("embed")).headers.get("x-repomind-state")).toBe("unavailable");
  });

  it("keeps showing the map when GitHub is merely down", async () => {
    later(25 * 3_600_000);
    s.github.repo = new GitHubError("UPSTREAM_UNAVAILABLE", "503");
    expect((await call("embed")).headers.get("x-repomind-state")).toBe("ready");
  });
});

describe("freshness (RM-0902)", () => {
  it("checks at most once per window, across requests, options, and servers", async () => {
    for (let i = 0; i < 5; i++) await call("embed", `?width=${500 + i}`);
    expect(s.deferred).toHaveLength(0); // Checked at T0.
    later(HEAD_CHECK_WINDOW_MS);
    const otherServer = createEmbedService(deps);
    await Promise.all([call("embed"), call("badge"), call("embed", "?theme=dark"), otherServer({ owner: "acme", repo: "widgets", ref: "", ip: "2.2.2.2", userAgent: CAMO })]);
    expect(s.github.resolveCalls).toBe(0); // Only after the response.
    await runDeferred();
    expect(s.github.resolveCalls).toBe(1);
    await call("embed");
    await runDeferred();
    expect(s.github.resolveCalls).toBe(1);
    later(HEAD_CHECK_WINDOW_MS);
    await call("embed");
    await runDeferred();
    expect(s.github.resolveCalls).toBe(2);
  });

  it("queues an analysis only when the branch moved, then shows the new map", async () => {
    later(HEAD_CHECK_WINDOW_MS);
    await call("embed");
    await runDeferred();
    expect(s.ensured).toHaveLength(0);

    s.github.head = NEW;
    later(HEAD_CHECK_WINDOW_MS);
    expect((await call("embed")).headers.get("x-repomind-state")).toBe("ready"); // The old map, at once.
    await runDeferred();
    expect(s.ensured).toHaveLength(1);
    expect(s.ensured[0]).toMatchObject({ commitSha: NEW, priority: 40, reason: "embed" });
    expect(s.repo!.headSha).toBe(NEW);
  });

  it("switches at once when the new commit was already mapped", async () => {
    s.snapshots.push(snap(NEW));
    s.github.head = NEW;
    later(HEAD_CHECK_WINDOW_MS);
    await call("embed");
    await runDeferred();
    expect(await (await call("embed")).text()).toContain("bbbbbbb");
  });

  it("keeps a branch's old map until its new one is ready", async () => {
    s.refs.set("dev", { commitSha: OLD, resolvedAt: T0 });
    s.github.head = NEW;
    later(HEAD_CHECK_WINDOW_MS);
    await call("embed", "?ref=dev");
    await runDeferred();
    expect(s.ensured).toHaveLength(1);
    expect(await (await call("embed", "?ref=dev")).text()).toContain("aaaaaaa");
    s.snapshots = [snap(OLD), snap(NEW)];
    later(HEAD_CHECK_WINDOW_MS);
    await call("embed", "?ref=dev");
    await runDeferred();
    expect(await (await call("embed", "?ref=dev")).text()).toContain("bbbbbbb");
  });

  it("never checks a pinned commit, and explains an unknown ref", async () => {
    later(HEAD_CHECK_WINDOW_MS);
    expect((await call("embed", `?ref=${OLD}`)).headers.get("x-repomind-state")).toBe("ready");
    expect(s.deferred).toHaveLength(0);
    expect((await call("embed", "?ref=nope")).headers.get("x-repomind-state")).toBe("unavailable");
  });
});

describe("outages", () => {
  it("isn't cacheable, so caches keep the last good picture", async () => {
    s.down = true;
    for (const kind of ["embed", "badge"] as const) {
      const res = await call(kind);
      expect(res.status).toBe(503);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expectLockedDown(res);
      expect(await res.text()).toMatch(/^<svg /);
    }
  });
});

describe("GET badge.svg", () => {
  it.each([
    ["files", "repomind: 2.4k files"],
    ["cycles", "repomind: 3 cycles"],
    ["packages", "repomind: 312 packages"],
    ["map", "repomind: view map"],
  ])("%s", async (metric, text) => {
    const res = await call("badge", `?metric=${metric}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe(READY_CACHE_CONTROL);
    expectLockedDown(res);
    const svg = await res.text();
    expect(svg).toContain(`aria-label="${text}"`);
    expect(svg).toMatchSnapshot();
    expect((await call("badge", `?metric=${metric}`, { "if-none-match": res.headers.get("etag")! })).status).toBe(304);
    expect(s.graphLoads).toBe(0);
  });

  it("takes a label, escaped", async () => {
    const svg = await (await call("badge", `?label=${encodeURIComponent('<b onload="x">')}`)).text();
    expect(svg).not.toContain("<b ");
    expect(svg).toContain("&lt;b onload=");
    expect((await call("badge", `?label=${"x".repeat(41)}`)).status).toBe(400);
    expect((await call("badge", "?metric=stars")).status).toBe(400);
  });

  it("says mapping… before the first map", async () => {
    s.repo = null;
    s.latest = null;
    s.snapshots = [];
    const res = await call("badge", "?metric=files");
    expect(res.headers.get("cache-control")).toBe(PENDING_CACHE_CONTROL);
    expect(await res.text()).toContain('aria-label="repomind: mapping…"');
  });
});

describe("options and snippets", () => {
  it("round-trips through the query string", () => {
    expect(embedSearch(DEFAULT_EMBED)).toBe("");
    const o = { theme: "dark", width: 640, depth: 2, focus: "src/(app) & more", hide: ["types"], ref: "feature/x" } as const;
    expect(parseEmbedQuery(new URLSearchParams(embedSearch(o)))).toEqual(o);
    expect(parseEmbedQuery(new URLSearchParams("hide=none")).hide).toEqual([]);
    expect(embedSearch({ ...DEFAULT_EMBED, hide: [] })).toBe("?hide=none");
    expect(parseBadgeQuery(new URLSearchParams(badgeSearch({ metric: "cycles", label: "my map", ref: "" })))).toEqual({ metric: "cycles", label: "my map", ref: "" });
  });

  it("can't be broken out of", () => {
    const out = snippets("https://repomind.dev", "acme", "widgets", { ...DEFAULT_EMBED, focus: 'a"><script>)](x' }, { metric: "files", label: ")](x", ref: "" });
    expect(out.markdown).not.toContain(")](x");
    expect(out.badge).not.toContain(")](x");
    expect(out.html).not.toContain("<script");
    expect(out.html).toContain("theme=dark&amp;focus=");
    expect(snippets("https://repomind.dev", "acme", "widgets", DEFAULT_EMBED, { metric: "map", label: null, ref: "" }).html).toMatchInlineSnapshot(`
      "<a href="https://repomind.dev/acme/widgets?ref=embed">
        <picture>
          <source media="(prefers-color-scheme: dark)" srcset="https://repomind.dev/acme/widgets/embed.svg?theme=dark">
          <img alt="Architecture map of acme/widgets" src="https://repomind.dev/acme/widgets/embed.svg?theme=light">
        </picture>
      </a>"
    `);
  });
});

describe("helpers", () => {
  it("formats days coarsely", () => {
    const ago = (d: number) => relativeDay(new Date(T0.getTime() - d * 86_400_000), T0);
    expect([0, 1, 2, 44, 60, 364, 400, 800, -1].map(ago)).toEqual(["today", "1 day ago", "2 days ago", "44 days ago", "2 months ago", "12 months ago", "1 year ago", "2 years ago", "today"]);
  });

  it("matches ETags the way caches send them", () => {
    expect(etagMatches("*", '"a"')).toBe(true);
    expect(etagMatches('"b"', '"a"')).toBe(false);
    expect(etagMatches(null, '"a"')).toBe(false);
  });

  it("bounds the cache and forgets failures", async () => {
    const c = new LoadCache<number>(2);
    await c.get("a", 1, async () => 1);
    await c.get("b", 1, async () => 2);
    await c.get("a", 1, async () => 9);
    await c.get("c", 1, async () => 3);
    expect([c.has("a"), c.has("b"), c.has("c"), c.size]).toEqual([true, false, true, 2]);
    await expect(c.get("d", 1, async () => Promise.reject(new Error("x")))).rejects.toThrow("x");
    expect(c.has("d")).toBe(false);
  });
});
