import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { ExploreItem, ExplorePage } from "@repomind/db";
import { getExplore, toExploreCard, type ExploreSource } from "@/lib/explore";
import { filterCards } from "@/app/(landing)/explore/ExploreGrid";

vi.mock("@/lib/env", () => ({ env: { NEXTAUTH_SECRET: "s".repeat(40) } }));

const { createExploreHandlers, EXPLORE_CACHE_CONTROL, THUMBNAIL_CACHE_CONTROL } = await import("./exploreRoutes");
const { memoryLimiter } = await import("./limits");

/** RM-0803: `GET /-/api/v1/explore`, the thumbnail route, and the card mapping. */

const item = (name: string, rank: number, frameworks: string[] = []): ExploreItem => ({
  owner: "acme",
  name,
  description: `${name} library`,
  stars: 1200,
  rank,
  snapshotId: "0b6c3c5e-1f0a-4c55-9a52-5b8f2a7f1e01",
  commitSha: "a".repeat(40),
  finishedAt: new Date("2026-12-01T00:00:00Z"),
  stats: {
    files: 120,
    sourceFiles: 100,
    edges: 340,
    packages: 12,
    cycles: 2,
    entryPoints: 3,
    loc: 9000,
    languages: {},
    frameworks,
    truncated: false,
    hotspots: [],
    entryPointPaths: [],
  },
});

function source(items: ExploreItem[]): ExploreSource & { calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    calls,
    async list(o) {
      calls.push(o);
      const matching = items.filter((i) => (!o.framework || i.stats.frameworks.includes(o.framework)) && i.rank > (o.cursor ?? 0));
      const page: ExplorePage = { items: matching.slice(0, o.limit), nextCursor: matching.length > o.limit ? matching[o.limit - 1]!.rank : null };
      return page;
    },
    async frameworks() {
      return [{ framework: "next", count: 1 }, { framework: "unknownfw", count: 1 }];
    },
  };
}

const req = (url: string) => new NextRequest(new URL(url, "http://localhost"));

describe("explore", () => {
  it("maps items to cards with map and thumbnail links", () => {
    const card = toExploreCard(item("ky", 1));
    expect(card).toMatchObject({
      owner: "acme",
      name: "ky",
      files: 120,
      imports: 340,
      cycles: 2,
      mapPath: "/acme/ky?ref=explore",
      thumbnailPath: "/-/api/v1/snapshots/0b6c3c5e-1f0a-4c55-9a52-5b8f2a7f1e01/thumbnail",
      updatedAt: "2026-12-01T00:00:00.000Z",
    });
  });

  it("labels frameworks and passes filters and pages through", async () => {
    const src = source([item("a", 1, ["next"]), item("b", 2, ["vite"])]);
    const result = await getExplore(src, { framework: "next", limit: 10 });
    expect(result.items.map((c) => c.name)).toEqual(["a"]);
    expect(result.frameworks).toEqual([
      { id: "next", label: "Next.js", count: 1 },
      { id: "unknownfw", label: "unknownfw", count: 1 },
    ]);
    expect(src.calls[0]).toEqual({ framework: "next", cursor: null, limit: 10 });
  });

  it("filters cards by every word of the query", () => {
    const cards = [item("hono", 1), item("ky", 2)].map(toExploreCard);
    expect(filterCards(cards, "acme hon").map((c) => c.name)).toEqual(["hono"]);
    expect(filterCards(cards, "  ").map((c) => c.name)).toEqual(["hono", "ky"]);
    expect(filterCards(cards, "nothing")).toEqual([]);
  });
});

describe("GET /-/api/v1/explore", () => {
  it("returns cards with an hour of CDN caching", async () => {
    const h = createExploreHandlers({ load: (q) => getExplore(source([item("a", 1)]), q), thumbnail: async () => null, limiter: memoryLimiter() });
    const res = await h.explore(req("/-/api/v1/explore?limit=5"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe(EXPLORE_CACHE_CONTROL);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.data.items[0].name).toBe("a");
  });

  it("rejects unknown params and bad values", async () => {
    const load = vi.fn();
    const h = createExploreHandlers({ load, thumbnail: async () => null, limiter: memoryLimiter() });
    for (const url of ["/-/api/v1/explore?sort=stars", "/-/api/v1/explore?framework=Next%20JS", "/-/api/v1/explore?cursor=-1", "/-/api/v1/explore?limit=1000"]) {
      const res = await h.explore(req(url));
      expect(res.status, url).toBe(400);
      expect((await res.json()).error.code).toBe("INVALID_INPUT");
    }
    expect(load).not.toHaveBeenCalled();
  });

  it("answers 503 when the database is down", async () => {
    const down = Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
    const h = createExploreHandlers({ load: async () => Promise.reject(down), thumbnail: async () => null, limiter: memoryLimiter() });
    const res = await h.explore(req("/-/api/v1/explore"));
    expect(res.status).toBe(503);
  });
});

describe("GET /-/api/v1/snapshots/{id}/thumbnail", () => {
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

  it("serves a locked-down, immutable SVG", async () => {
    const h = createExploreHandlers({ load: vi.fn(), thumbnail: async () => "<svg/>", limiter: memoryLimiter() });
    const res = await h.thumbnail(req("/x"), ctx("0b6c3c5e-1f0a-4c55-9a52-5b8f2a7f1e01"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("image/svg+xml");
    expect(res.headers.get("Cache-Control")).toBe(THUMBNAIL_CACHE_CONTROL);
    expect(res.headers.get("Content-Security-Policy")).toBe("default-src 'none'; style-src 'unsafe-inline'");
    expect(await res.text()).toBe("<svg/>");
  });

  it("404s for missing or private snapshots and 400s for bad ids", async () => {
    const h = createExploreHandlers({ load: vi.fn(), thumbnail: async () => null, limiter: memoryLimiter() });
    expect((await h.thumbnail(req("/x"), ctx("0b6c3c5e-1f0a-4c55-9a52-5b8f2a7f1e01"))).status).toBe(404);
    expect((await h.thumbnail(req("/x"), ctx("../../etc"))).status).toBe(400);
  });
});
