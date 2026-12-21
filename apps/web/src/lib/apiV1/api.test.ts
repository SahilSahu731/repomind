import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { EnsureSnapshotInput, Job, Repository, Snapshot } from "@repomind/db";
import { GitHubError, type GitHubRepository } from "@repomind/github/server";

vi.mock("@/lib/env", () => ({ env: { NEXTAUTH_SECRET: "s".repeat(40) } }));

const { createHandlers } = await import("./routes");
const { memoryLimiter, limitHeaders } = await import("./limits");
const { memoryActiveAnalyses } = await import("./active");
const { isBot } = await import("./bots");
const { parseRef } = await import("./service");
import type { ApiDeps, ApiStore } from "./service";

const SHA = "a".repeat(40);
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130 Safari/537.36";
const REPO_ID = "11111111-1111-4111-8111-111111111111";
const SNAP_ID = "22222222-2222-4222-8222-222222222222";
const JOB_ID = "33333333-3333-4333-8333-333333333333";

const meta: GitHubRepository = {
  githubRepoId: 1,
  owner: "acme",
  name: "widgets",
  isPrivate: false,
  defaultBranch: "main",
  description: "Widgets",
  stars: 5,
  primaryLanguage: "TypeScript",
  topics: [],
  archived: false,
  pushedAt: null,
  sizeKb: 10,
};

function repoRow(over: Partial<Repository> = {}): Repository {
  return {
    id: REPO_ID,
    githubRepoId: 1,
    owner: "acme",
    name: "widgets",
    fullNameLower: "acme/widgets",
    isPrivate: false,
    defaultBranch: "main",
    description: "Widgets",
    stars: 5,
    primaryLanguage: "TypeScript",
    topics: [],
    archived: false,
    pushedAt: null,
    headSha: null,
    headCheckedAt: null,
    metadataEtag: null,
    metadataSyncedAt: new Date(),
    featuredRank: null,
    latestSnapshotId: null,
    blockedReason: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...over,
  } as Repository;
}

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    id: SNAP_ID,
    repositoryId: REPO_ID,
    commitSha: SHA,
    engineCompat: 2,
    status: "ready",
    errorCode: null,
    errorMessage: null,
    stats: null,
    artifactKey: "g/2/1/aaa.json",
    finishedAt: new Date("2026-01-01T00:00:00Z"),
    ...over,
  } as Snapshot;
}

function job(over: Partial<Job> = {}): Job {
  return {
    id: JOB_ID,
    kind: "snapshot",
    status: "queued",
    payload: { snapshotId: SNAP_ID },
    progress: null,
    errorCode: null,
    lastError: null,
    ...over,
  } as Job;
}

let state: {
  repo: Repository | null;
  snapshot: Snapshot | null;
  job: Job | null;
  ensured: EnsureSnapshotInput[];
  ghCalls: number;
  /** Give every new analysis its own job (kept in `jobs`), for the concurrency tests. */
  distinctJobs?: boolean;
  jobs: Map<string, Job>;
};
let github: ApiDeps["github"];
let analysisEnabled: boolean;

function store(): ApiStore {
  return {
    findRepository: async () => state.repo,
    getRepositoryById: async () => state.repo,
    saveRepositoryMeta: async (m) => (state.repo = repoRow({ owner: m.owner, name: m.name, isPrivate: m.isPrivate })),
    getCachedRef: async () => null,
    putRef: async () => {},
    getSnapshot: async () => state.snapshot,
    getLatestReady: async () => (state.snapshot?.status === "ready" ? state.snapshot : null),
    getSnapshotById: async (id) => (state.snapshot?.id === id ? state.snapshot : null),
    ensureSnapshotRow: async (input) => {
      state.ensured.push(input);
      state.snapshot = snap({ status: "queued", artifactKey: null, finishedAt: null });
      state.job = state.distinctJobs ? job({ id: `33333333-3333-4333-8333-${String(state.ensured.length).padStart(12, "0")}` }) : job();
      state.jobs.set(state.job.id, state.job);
      return { state: "pending", snapshot: state.snapshot, job: state.job as Job<"snapshot">, created: true };
    },
    getJob: async (id) => (state.job?.id === id ? state.job : (state.jobs.get(id) ?? null)),
    getActiveSnapshotJob: async () => state.job,
    queuePosition: async () => 3,
  };
}

let handlers: ReturnType<typeof createHandlers>;
let userId: string | undefined;

beforeEach(() => {
  state = { repo: repoRow(), snapshot: null, job: null, ensured: [], ghCalls: 0, jobs: new Map() };
  analysisEnabled = true;
  userId = undefined;
  github = {
    resolveRef: async (_o, _r, ref) => {
      state.ghCalls++;
      if (ref === "missing") throw new GitHubError("REF_NOT_FOUND", "no");
      return { commitSha: SHA, ref: ref || "HEAD", kind: "default", name: ref, path: "", defaultBranch: "main" };
    },
    getRepository: async () => meta,
  };
  handlers = createHandlers({
    deps: () => ({ store: store(), github, compat: 2, analysisEnabled, graphUrl: (s) => (s.artifactKey ? `https://cdn.test/${s.artifactKey}` : null) }),
    limiter: memoryLimiter(),
    userId: async () => userId,
    active: memoryActiveAnalyses(),
  });
});

const params = <T,>(p: T) => ({ params: Promise.resolve(p) });
const get = (path: string, ip = "1.1.1.1") => new NextRequest(`http://localhost/-/api/v1${path}`, { headers: { "x-real-ip": ip, "user-agent": UA } });
const post = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(`http://localhost/-/api/v1${path}`, {
    method: "POST",
    headers: { "x-real-ip": "2.2.2.2", "user-agent": UA, ...headers },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
const status = async (owner = "acme", repo = "widgets", ref = "") =>
  handlers.repoStatus(get(`/repos/${owner}/${repo}${ref ? `?ref=${encodeURIComponent(ref)}` : ""}`), params({ owner, repo }));
const ensure = (body?: unknown, headers?: Record<string, string>, owner = "acme", repo = "widgets") =>
  handlers.ensure(post(`/repos/${owner}/${repo}/snapshots`, body, headers), params({ owner, repo }));
const code = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

describe("GET /repos/{owner}/{repo}", () => {
  it("returns repository, commit, and snapshot with rate-limit headers", async () => {
    state.snapshot = snap();
    const res = await status();
    expect(res.status).toBe(200);
    expect(res.headers.get("RateLimit-Limit")).toBe("600");
    const { data } = await res.json();
    expect(data.repository.fullName).toBe("acme/widgets");
    expect(data.ref).toBe("main");
    expect(data.commitSha).toBe(SHA);
    expect(data.snapshot.graphUrl).toBe("https://cdn.test/g/2/1/aaa.json");
    expect(data.latestReady.id).toBe(SNAP_ID);
    expect(data.job).toBeNull();
  });

  it("includes the active job with its queue position", async () => {
    state.snapshot = snap({ status: "queued" });
    state.job = job();
    const { data } = await (await status()).json();
    expect(data.snapshot.graphUrl).toBeNull();
    expect(data.job).toMatchObject({ id: JOB_ID, queuePosition: 3, snapshotId: SNAP_ID });
  });

  it("syncs missing metadata inline", async () => {
    state.repo = null;
    const { data } = await (await status()).json();
    expect(data.repository.owner).toBe("acme");
  });

  it.each([
    ["INVALID_REPO_URL", 400, () => status("bad_owner", "x")],
    ["INVALID_REPO_URL", 400, () => status("acme", "..")],
    ["INVALID_INPUT", 400, () => status("acme", "widgets", "a..b")],
    ["REF_NOT_FOUND", 404, () => status("acme", "widgets", "missing")],
  ])("answers %s (%i)", async (expected, http, call) => {
    const res = await call();
    expect(res.status).toBe(http);
    expect(await code(res)).toBe(expected);
  });

  it("answers REPO_NOT_FOUND, REPO_PRIVATE, REPO_BLOCKED and UPSTREAM_UNAVAILABLE", async () => {
    state.repo = null;
    github.getRepository = async () => {
      throw new GitHubError("REPO_NOT_FOUND", "x", 404);
    };
    expect(await code(await status())).toBe("REPO_NOT_FOUND");

    github.getRepository = async () => ({ ...meta, isPrivate: true });
    const priv = await status();
    expect([priv.status, await code(priv)]).toEqual([403, "REPO_PRIVATE"]);

    state.repo = repoRow({ blockedReason: "dmca" });
    const blocked = await status();
    expect([blocked.status, await code(blocked)]).toEqual([451, "REPO_BLOCKED"]);

    state.repo = null;
    github.getRepository = async () => {
      throw new GitHubError("UPSTREAM_UNAVAILABLE", "x", 502);
    };
    const down = await status();
    expect([down.status, await code(down)]).toEqual([503, "UPSTREAM_UNAVAILABLE"]);
  });

  it("serves stale metadata when GitHub is down", async () => {
    state.repo = repoRow({ metadataSyncedAt: new Date(0) });
    github.getRepository = async () => {
      throw new GitHubError("UPSTREAM_UNAVAILABLE", "x", 502);
    };
    expect((await status()).status).toBe(200);
  });

  it("hides internal errors behind INTERNAL with a request id", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    github.resolveRef = async () => {
      throw new Error("db exploded: secret");
    };
    const res = await status();
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body.error.code).toBe("INTERNAL");
    expect(body.error.message).not.toContain("secret");
    expect(body.error.message).toMatch(/request [0-9a-f-]{36}/);
  });

  it("limits reads to 600 a minute per IP", async () => {
    for (let i = 0; i < 600; i++) await handlers.snapshot(get(`/snapshots/${SNAP_ID}`, "9.9.9.9"), params({ id: SNAP_ID }));
    const res = await status("acme", "widgets");
    expect(res.status).toBe(200); // a different IP
    state.snapshot = snap();
    const limited = await handlers.snapshot(get(`/snapshots/${SNAP_ID}`, "9.9.9.9"), params({ id: SNAP_ID }));
    expect(limited.status).toBe(429);
    expect(await code(limited)).toBe("RATE_LIMITED");
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
  });
});

describe("POST /repos/{owner}/{repo}/snapshots", () => {
  it("queues a new analysis with 202 and returns 200 once ready", async () => {
    const res = await ensure({ ref: "main" });
    expect(res.status).toBe(202);
    const { data } = await res.json();
    expect(data.snapshot.status).toBe("queued");
    expect(data.job.id).toBe(JOB_ID);
    expect(state.ensured[0]).toMatchObject({ repositoryId: REPO_ID, commitSha: SHA, compat: 2, reason: "view" });
    expect(res.headers.get("RateLimit-Limit")).toBe("10");

    state.snapshot = snap();
    const ready = await ensure();
    expect(ready.status).toBe(200);
    expect(state.ensured).toHaveLength(1);
  });

  it("joins a running analysis without counting against limits", async () => {
    state.snapshot = snap({ status: "running" });
    state.job = job({ status: "running" });
    const res = await ensure(undefined, { "user-agent": "Googlebot/2.1" });
    expect(res.status).toBe(202);
    expect(state.ensured).toHaveLength(0);
  });

  it("never lets bots start analyses", async () => {
    for (const ua of ["Googlebot/2.1 (+http://www.google.com/bot.html)", "curl/8.0", ""]) {
      const res = await ensure({}, { "user-agent": ua });
      expect([res.status, await code(res)]).toEqual([403, "FORBIDDEN"]);
    }
    expect(state.ensured).toHaveLength(0);
  });

  it("limits anonymous analyses to 10 an hour and signed-in users to 60", async () => {
    const run = async () => {
      state.snapshot = null;
      return ensure();
    };
    for (let i = 0; i < 10; i++) expect((await run()).status).toBe(202);
    const limited = await run();
    expect([limited.status, await code(limited)]).toEqual([429, "RATE_LIMITED"]);

    userId = "44444444-4444-4444-8444-444444444444";
    const signedIn = await run();
    expect(signedIn.status).toBe(202);
    expect(signedIn.headers.get("RateLimit-Limit")).toBe("60");
    expect(state.ensured.at(-1)?.requestedByUserId).toBe(userId);
  });

  it("caps concurrent new analyses at 2 per IP and 5 per signed-in user", async () => {
    state.distinctJobs = true;
    const run = async () => {
      state.snapshot = null;
      return ensure();
    };
    expect((await run()).status).toBe(202);
    expect((await run()).status).toBe(202);
    const third = await run();
    expect([third.status, await code(third)]).toEqual([429, "RATE_LIMITED"]);
    expect(state.ensured).toHaveLength(2);

    // A finished job frees its slot at once.
    const first = [...state.jobs.values()][0]!;
    state.jobs.set(first.id, { ...first, status: "succeeded" });
    expect((await run()).status).toBe(202);

    userId = "44444444-4444-4444-8444-444444444444";
    for (let i = 0; i < 5; i++) expect((await run()).status).toBe(202);
    const sixth = await run();
    expect([sixth.status, await code(sixth)]).toEqual([429, "RATE_LIMITED"]);
  });

  it("respects ANALYSIS_ENABLED but still serves ready snapshots", async () => {
    analysisEnabled = false;
    const res = await ensure();
    expect([res.status, await code(res)]).toEqual([503, "UPSTREAM_UNAVAILABLE"]);
    state.snapshot = snap();
    expect((await ensure()).status).toBe(200);
  });

  it("rejects bad bodies", async () => {
    for (const body of ["{nope", { ref: 3 }, { ref: "main", extra: 1 }, [1]]) {
      const res = await ensure(body);
      expect([res.status, await code(res)]).toEqual([400, "INVALID_INPUT"]);
    }
  });

  it("reports permanent failures with their own code", async () => {
    state.snapshot = snap({ status: "failed", errorCode: "REPO_TOO_LARGE" });
    const s = store();
    s.ensureSnapshotRow = async () => ({ state: "failed", snapshot: state.snapshot!, created: false });
    handlers = createHandlers({
      deps: () => ({ store: s, github, compat: 2, analysisEnabled: true, graphUrl: () => null }),
      limiter: memoryLimiter(),
      userId: async () => undefined,
      active: memoryActiveAnalyses(),
    });
    const res = await ensure();
    expect([res.status, await code(res)]).toEqual([422, "REPO_TOO_LARGE"]);
  });
});

describe("jobs and snapshots", () => {
  it("returns job progress for polling", async () => {
    state.job = job({ status: "running", progress: { step: "parsing", done: 5, total: 10, startedAt: "2026-01-01T00:00:00Z" } });
    const res = await handlers.job(get(`/jobs/${JOB_ID}`), params({ id: JOB_ID }));
    expect(res.headers.get("RateLimit-Limit")).toBe("120");
    const { data } = await res.json();
    expect(data).toMatchObject({ status: "running", queuePosition: null, progress: { step: "parsing", done: 5 } });
  });

  it("answers NOT_FOUND for unknown or malformed ids", async () => {
    for (const id of [JOB_ID, "not-a-uuid", "../../etc"]) {
      const res = await handlers.job(get(`/jobs/x`), params({ id }));
      expect([res.status, await code(res)]).toEqual([404, "NOT_FOUND"]);
    }
  });

  it("returns a snapshot and redirects to its graph", async () => {
    state.snapshot = snap();
    const res = await handlers.snapshot(get(`/snapshots/${SNAP_ID}`), params({ id: SNAP_ID }));
    expect((await res.json()).data.status).toBe("ready");
    const graph = await handlers.graph(get(`/snapshots/${SNAP_ID}/graph`), params({ id: SNAP_ID }));
    expect(graph.status).toBe(302);
    expect(graph.headers.get("location")).toBe("https://cdn.test/g/2/1/aaa.json");
  });

  it("has no graph until the snapshot is ready, and hides private repos", async () => {
    state.snapshot = snap({ status: "running", artifactKey: null });
    expect(await code(await handlers.graph(get(`/g`), params({ id: SNAP_ID })))).toBe("NOT_FOUND");
    state.snapshot = snap();
    state.repo = repoRow({ isPrivate: true });
    expect(await code(await handlers.snapshot(get(`/s`), params({ id: SNAP_ID })))).toBe("REPO_PRIVATE");
  });
});

describe("helpers", () => {
  it("validates refs before they reach GitHub (07 T6)", () => {
    expect(parseRef("feature/login-page")).toBe("feature/login-page");
    expect(parseRef("v1.2.0")).toBe("v1.2.0");
    for (const bad of ["a..b", "has space", "x:y", "/lead", "trail/", "a//b", "x.lock", "@{u}", "x".repeat(256), "new\nline"])
      expect(() => parseRef(bad)).toThrow();
  });

  it("detects bots", () => {
    expect(isBot(UA)).toBe(false);
    expect(isBot("Slackbot-LinkExpanding 1.0")).toBe(true);
    expect(isBot(null)).toBe(true);
  });

  it("formats limit headers", () => {
    expect(limitHeaders({ success: false, limit: 10, remaining: 0, reset: 61_000 }, 0)).toEqual({
      "RateLimit-Limit": "10",
      "RateLimit-Remaining": "0",
      "RateLimit-Reset": "61",
      "Retry-After": "61",
    });
  });
});

describe("outages", () => {
  it("maps a refused database connection to UPSTREAM_UNAVAILABLE", async () => {
    const { toErrorResponse } = await import("./http");
    const err = new Error("Failed query", { cause: Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" }) });
    const res = toErrorResponse(err);
    expect(res.status).toBe(503);
    expect((await res.json()).error.code).toBe("UPSTREAM_UNAVAILABLE");
  });
});
