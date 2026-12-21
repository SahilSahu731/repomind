import "server-only";
import { captureServer } from "@/lib/analyticsServer";
import type { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { CodedError } from "@repomind/db";
import { isValidOwner, isValidRepo } from "@repomind/github";
import { env } from "@/lib/env";
import { activeAnalyses, CONCURRENT_LIMITS, type ActiveAnalyses } from "./active";
import { isBot } from "./bots";
import { apiError, handle, ok } from "./http";
import { clientIp, limit, limitHeaders, type Bucket, type Limiter } from "./limits";
import { ensureSnapshot, getGraphLocation, getJobStatus, getRepoStatus, getSnapshotStatus, type ApiDeps } from "./service";

/** HTTP handlers for `/-/api/v1` (05 §9.2), with deps injectable for tests. */

export interface RouteContext {
  deps: () => ApiDeps;
  limiter: Limiter;
  userId: (req: NextRequest) => Promise<string | undefined>;
  /** Jobs each requester started, for the concurrent-analysis cap (05 §9.5). */
  active: ActiveAnalyses;
}

async function sessionUserId(req: NextRequest): Promise<string | undefined> {
  try {
    const token = await getToken({ req, secret: env.NEXTAUTH_SECRET });
    return typeof token?.id === "string" ? token.id : undefined;
  } catch {
    return undefined;
  }
}

async function guard(ctx: RouteContext, bucket: Bucket, key: string): Promise<{ headers: Record<string, string>; limited: NextResponse | null }> {
  const r = await ctx.limiter(bucket, key);
  const headers = limitHeaders(r);
  return { headers, limited: r.success ? null : apiError("RATE_LIMITED", undefined, headers) };
}

/** Before `deps()`, which refuses during an outage: a wrong name is the caller's error either way. */
function assertName(owner: string, repo: string): void {
  if (!isValidOwner(owner) || !isValidRepo(repo)) throw new CodedError("INVALID_REPO_URL");
}

type P<T> = { params: Promise<T> };

export function createHandlers(ctx: RouteContext) {
  return {
    repoStatus: handle(async (req: NextRequest, { params }: P<{ owner: string; repo: string }>) => {
      const { headers, limited } = await guard(ctx, "read", clientIp(req));
      if (limited) return limited;
      const { owner, repo } = await params;
      assertName(owner, repo);
      return ok(await getRepoStatus(ctx.deps(), owner, repo, req.nextUrl.searchParams.get("ref")), 200, headers);
    }),

    ensure: handle(async (req: NextRequest, { params }: P<{ owner: string; repo: string }>) => {
      const { owner, repo } = await params;
      assertName(owner, repo);
      let body: unknown = {};
      const text = await req.text();
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          return apiError("INVALID_INPUT", "The body must be JSON.");
        }
      }
      if (typeof body !== "object" || body === null || Array.isArray(body)) return apiError("INVALID_INPUT");
      const extra = Object.keys(body).filter((k) => k !== "ref");
      if (extra.length) return apiError("INVALID_INPUT", `Unknown field: ${extra[0]}`);
      const ref = (body as { ref?: unknown }).ref;
      if (ref !== undefined && typeof ref !== "string") return apiError("INVALID_INPUT", "`ref` must be a string.");

      const userId = await ctx.userId(req);
      const deps = ctx.deps();
      const requester = userId ? `user:${userId}` : `ip:${clientIp(req)}`;
      let headers: Record<string, string> = {};
      let started = false;
      const result = await ensureSnapshot(deps, owner, repo, ref, {
        ...(userId ? { userId } : {}),
        beforeNewAnalysis: async () => {
          if (isBot(req.headers.get("user-agent"))) throw new CodedError("FORBIDDEN", "Automated clients can't start analyses.");
          // Concurrency first, so a refused request doesn't use up the hourly quota.
          const ids = await ctx.active.list(requester);
          const jobs = await Promise.all(ids.map((id) => deps.store.getJob(id)));
          const done = ids.filter((_, i) => !jobs[i] || (jobs[i].status !== "queued" && jobs[i].status !== "running"));
          await ctx.active.remove(requester, done);
          const cap = userId ? CONCURRENT_LIMITS.user : CONCURRENT_LIMITS.anon;
          if (ids.length - done.length >= cap)
            throw new CodedError("RATE_LIMITED", `You already have ${cap} analyses running. Try again when one finishes.`);
          const g = await guard(ctx, userId ? "analysisUser" : "analysisAnon", userId ?? clientIp(req));
          headers = g.headers;
          if (g.limited) throw new CodedError("RATE_LIMITED");
          // Private repos are refused before this point until S07; never send their names.
          captureServer("analysis_requested", { repo: `${owner}/${repo}`, signed_in: Boolean(userId) });
          started = true;
        },
      });
      if (started && result.job) await ctx.active.add(requester, result.job.id);
      return ok({ snapshot: result.snapshot, job: result.job }, result.status, headers);
    }),

    job: handle(async (req: NextRequest, { params }: P<{ id: string }>) => {
      const { headers, limited } = await guard(ctx, "poll", clientIp(req));
      if (limited) return limited;
      return ok(await getJobStatus(ctx.deps(), (await params).id), 200, headers);
    }),

    snapshot: handle(async (req: NextRequest, { params }: P<{ id: string }>) => {
      const { headers, limited } = await guard(ctx, "read", clientIp(req));
      if (limited) return limited;
      return ok(await getSnapshotStatus(ctx.deps(), (await params).id), 200, headers);
    }),

    graph: handle(async (req: NextRequest, { params }: P<{ id: string }>) => {
      const { headers, limited } = await guard(ctx, "read", clientIp(req));
      if (limited) return limited;
      const url = await getGraphLocation(ctx.deps(), (await params).id);
      return new Response(null, { status: 302, headers: { ...headers, Location: url, "Cache-Control": "no-store" } }) as NextResponse;
    }),
  };
}

let handlers: ReturnType<typeof createHandlers> | undefined;
/** Production handlers (lazy so builds don't touch env or the database). */
export async function liveHandlers() {
  const { apiDeps } = await import("./deps");
  handlers ??= createHandlers({ deps: apiDeps, limiter: limit, userId: sessionUserId, active: activeAnalyses });
  return handlers;
}
