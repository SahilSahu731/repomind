import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { CodedError } from "@repomind/db";
import { exploreQuerySchema, type ExploreQuery, type ExploreResult } from "@/lib/explore";
import { apiError, handle, ok } from "./http";
import { clientIp, limitHeaders, type Limiter } from "./limits";

/** `GET /-/api/v1/explore` and the snapshot thumbnail (RM-0803), with deps injectable for tests. */

export interface ExploreRouteContext {
  load: (query: ExploreQuery) => Promise<ExploreResult>;
  /** SVG for a public snapshot, or null when the snapshot doesn't exist, isn't ready, or is private. */
  thumbnail: (snapshotId: string) => Promise<string | null>;
  limiter: Limiter;
}

/** Explore changes when featured snapshots refresh (weekly); 1 hour at the CDN is plenty. */
export const EXPLORE_CACHE_CONTROL = "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400";
/** A snapshot never changes, so neither does its thumbnail. */
export const THUMBNAIL_CACHE_CONTROL = "public, max-age=31536000, immutable";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createExploreHandlers(ctx: ExploreRouteContext) {
  return {
    explore: handle(async (req: NextRequest) => {
      const r = await ctx.limiter("read", clientIp(req));
      const headers = limitHeaders(r);
      if (!r.success) return apiError("RATE_LIMITED", undefined, headers);
      const parsed = exploreQuerySchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
      if (!parsed.success) return apiError("INVALID_INPUT", parsed.error.issues[0]?.message, headers);
      return ok(await ctx.load(parsed.data), 200, { ...headers, "Cache-Control": EXPLORE_CACHE_CONTROL });
    }),

    thumbnail: handle(async (req: NextRequest, { params }: { params: Promise<{ id: string }> }) => {
      const r = await ctx.limiter("read", clientIp(req));
      if (!r.success) return apiError("RATE_LIMITED", undefined, limitHeaders(r));
      const { id } = await params;
      if (!UUID.test(id)) throw new CodedError("INVALID_INPUT", "Not a snapshot id.");
      const svg = await ctx.thumbnail(id);
      if (svg === null) return apiError("NOT_FOUND");
      return new NextResponse(svg, {
        status: 200,
        headers: {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": THUMBNAIL_CACHE_CONTROL,
          // Same lock-down as embeds (05 §20): an SVG opened directly can't run anything.
          "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }),
  };
}

let live: ReturnType<typeof createExploreHandlers> | undefined;
/** Production handlers (lazy so builds don't touch env or the database). */
export async function liveExploreHandlers() {
  const [{ loadExplore }, { snapshotThumbnail }, { limit }] = await Promise.all([
    import("@/lib/exploreServer"),
    import("@/lib/snapshotImages"),
    import("./limits"),
  ]);
  live ??= createExploreHandlers({ load: loadExplore, thumbnail: snapshotThumbnail, limiter: limit });
  return live;
}
