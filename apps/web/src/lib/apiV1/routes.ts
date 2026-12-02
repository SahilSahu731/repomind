import "server-only";
import type { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { CodedError } from "@repomind/db";
import { env } from "@/lib/env";
import { isBot } from "./bots";
import { apiError, handle, ok } from "./http";
import { clientIp, limit, limitHeaders, type Bucket, type Limiter } from "./limits";
import { ensureSnapshot, getGraphLocation, getJobStatus, getRepoStatus, getSnapshotStatus, type ApiDeps } from "./service";

/** HTTP handlers for `/-/api/v1` (05 §9.2), with deps injectable for tests. */

export interface RouteContext {
  deps: () => ApiDeps;
  limiter: Limiter;
  userId: (req: NextRequest) => Promise<string | undefined>;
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

type P<T> = { params: Promise<T> };

export function createHandlers(ctx: RouteContext) {
  return {
    repoStatus: handle(async (req: NextRequest, { params }: P<{ owner: string; repo: string }>) => {
      const { headers, limited } = await guard(ctx, "read", clientIp(req));
      if (limited) return limited;
      const { owner, repo } = await params;
      return ok(await getRepoStatus(ctx.deps(), owner, repo, req.nextUrl.searchParams.get("ref")), 200, headers);
    }),

    ensure: handle(async (req: NextRequest, { params }: P<{ owner: string; repo: string }>) => {
      const { owner, repo } = await params;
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
      let headers: Record<string, string> = {};
      const result = await ensureSnapshot(ctx.deps(), owner, repo, ref, {
        ...(userId ? { userId } : {}),
        beforeNewAnalysis: async () => {
          if (isBot(req.headers.get("user-agent"))) throw new CodedError("FORBIDDEN", "Automated clients can't start analyses.");
          const g = await guard(ctx, userId ? "analysisUser" : "analysisAnon", userId ?? clientIp(req));
          headers = g.headers;
          if (g.limited) throw new CodedError("RATE_LIMITED");
        },
      });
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
  handlers ??= createHandlers({ deps: apiDeps, limiter: limit, userId: sessionUserId });
  return handlers;
}
