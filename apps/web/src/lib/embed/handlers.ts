import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";
import type { RepoGraph } from "@repomind/core/graph";
import type { Snapshot } from "@repomind/db";
import { LAYOUT_VERSION } from "@repomind/layout";
import { badgeForMetric, renderBadge, renderEmbedSvg, renderMessageSvg, type BadgeInput } from "@repomind/render";
import { clientIp, limitHeaders, type Limiter } from "@/lib/apiV1/limits";
import { isConnectionError, noteDbError } from "@/lib/dbOutage";
import { LoadCache } from "./lru";
import { EMBED_THEMES, HIDE_KINDS, OptionError, parseBadgeQuery, parseEmbedQuery, WIDTH, type EmbedQuery, type EmbedThemeOption } from "./options";
import type { EmbedRequest, Resolved } from "./service";

/** `GET /{owner}/{repo}/embed.svg` and `badge.svg` (RM-0901, RM-0903), with deps injectable for tests. */

export const READY_CACHE_CONTROL = "public, max-age=300, s-maxage=300, stale-while-revalidate=86400";
export const PENDING_CACHE_CONTROL = "public, max-age=60";
export const UNAVAILABLE_CACHE_CONTROL = "public, max-age=300";
/** Bump when the drawing changes, so caches holding the old picture are refreshed. */
const RENDER_VERSION = 1;

export type EmbedState = "ready" | "pending" | "unavailable" | "invalid" | "error";

export interface EmbedRouteContext {
  resolve(request: EmbedRequest): Promise<Resolved>;
  getGraph(snapshot: Snapshot): Promise<RepoGraph>;
  /** Counts pictures that have to be drawn; cached ones are free. */
  limiter: Limiter;
  /** Shown in the picture's footer, e.g. "repomind.dev". */
  siteHost: string;
  now(): Date;
}

type Params = { params: Promise<{ owner: string; repo: string }> };

function svgResponse(svg: string, state: EmbedState, cacheControl: string, status = 200, etag?: string): Response {
  return new Response(status === 304 ? null : svg, {
    status,
    headers: {
      ...(status === 304 ? {} : { "Content-Type": "image/svg+xml; charset=utf-8" }),
      "Cache-Control": cacheControl,
      ...(etag ? { ETag: etag } : {}),
      // 05 §20: an SVG opened on its own can't run or load anything.
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "cross-origin",
      "X-RepoMind-State": state,
    },
  });
}

const etagOf = (...parts: unknown[]): string => `"${createHash("sha256").update(JSON.stringify(parts)).digest("base64url").slice(0, 27)}"`;

/** `If-None-Match` as caches send it: lists, weak tags, `*`. */
export function etagMatches(header: string | null, etag: string): boolean {
  if (!header) return false;
  return header.split(",").some((t) => t.trim() === "*" || t.trim().replace(/^W\//, "") === etag);
}

/** "today", "3 days ago": coarse, so the picture only changes once a day at most. */
export function relativeDay(date: Date, now: Date): string {
  const days = Math.max(0, Math.floor((now.getTime() - date.getTime()) / 86_400_000));
  const ago = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (days === 0) return "today";
  if (days < 45) return ago(days, "day");
  if (days < 365) return ago(Math.round(days / 30), "month");
  return ago(Math.floor(days / 365), "year");
}

const safeTheme = (q: URLSearchParams): EmbedThemeOption => EMBED_THEMES.find((t) => t === q.get("theme")) ?? "auto";

export function createEmbedHandlers(ctx: EmbedRouteContext) {
  // Weighted by compressed size; a parsed graph takes roughly ten times that.
  const graphs = new LoadCache<RepoGraph>(8 * 2 ** 20);
  const pictures = new LoadCache<string | null>(300);

  const request = async (req: NextRequest, { params }: Params, ref: string): Promise<EmbedRequest> => {
    const { owner, repo } = await params;
    return { owner, repo, ref, ip: clientIp(req), userAgent: req.headers.get("user-agent") };
  };

  const outage = (error: unknown, svg: string): Response => {
    if (isConnectionError(error)) noteDbError(error);
    console.warn("[embed] failed:", (error as Error).message.slice(0, 200));
    // Not cacheable, and an error status, so caches keep the last good picture instead of this.
    return svgResponse(svg, "error", "no-store", 503);
  };

  const draw = (owner: string, repo: string, snapshot: Snapshot, o: EmbedQuery, when: string, key: string) =>
    pictures.get(key, 1, async () => {
      const graph = await graphs.get(snapshot.artifactKey ?? snapshot.id, snapshot.artifactBytes ?? 1, () => ctx.getGraph(snapshot));
      return renderEmbedSvg(graph, {
        theme: o.theme,
        width: o.width,
        ...(o.depth !== null ? { depth: o.depth } : {}),
        ...(o.focus ? { focus: o.focus } : {}),
        hide: Object.fromEntries(HIDE_KINDS.map((k) => [k, o.hide.includes(k)])),
        title: `Architecture map of ${owner}/${repo}${o.focus ? `, ${o.focus}` : ""}`,
        footer: [ctx.siteHost, snapshot.commitSha.slice(0, 7), when].join(" · "),
      });
    });

  return {
    async embed(req: NextRequest, context: Params): Promise<Response> {
      const search = req.nextUrl.searchParams;
      const theme = safeTheme(search);
      let options: EmbedQuery;
      try {
        options = parseEmbedQuery(search);
      } catch (error) {
        if (!(error instanceof OptionError)) throw error;
        return svgResponse(renderMessageSvg({ theme, title: "This embed has a wrong option", message: error.message }), "invalid", PENDING_CACHE_CONTROL, 400);
      }
      const notice = (title: string, message?: string) => renderMessageSvg({ theme, width: options.width ?? WIDTH.default, title, ...(message ? { message } : {}) });
      try {
        const r = await request(req, context, options.ref);
        const found = await ctx.resolve(r);
        if (found.kind === "pending")
          return svgResponse(notice("Map is being generated…", `${ctx.siteHost} is reading the imports of ${r.owner}/${r.repo}.`), "pending", PENDING_CACHE_CONTROL);
        if (found.kind === "unavailable") return svgResponse(notice("Map not available", found.reason), "unavailable", UNAVAILABLE_CACHE_CONTROL);

        const { repository, snapshot } = found;
        const when = relativeDay(snapshot.commitDate ?? snapshot.finishedAt ?? ctx.now(), ctx.now());
        const { ref: _ref, ...drawn } = options;
        const etag = etagOf("embed", RENDER_VERSION, LAYOUT_VERSION, snapshot.id, repository.owner, repository.name, drawn, when, ctx.siteHost);
        if (etagMatches(req.headers.get("if-none-match"), etag)) return svgResponse("", "ready", READY_CACHE_CONTROL, 304, etag);
        if (!pictures.has(etag)) {
          const limited = await ctx.limiter("embedDraw", r.ip);
          if (!limited.success) {
            const res = svgResponse(notice("Too many requests", "Try again in a minute."), "error", "no-store", 429);
            for (const [k, v] of Object.entries(limitHeaders(limited))) res.headers.set(k, v);
            return res;
          }
        }
        const svg = await draw(repository.owner, repository.name, snapshot, options, when, etag);
        if (svg === null) return svgResponse(notice("Folder not found", `There is no "${options.focus}" folder in ${repository.owner}/${repository.name}.`), "unavailable", UNAVAILABLE_CACHE_CONTROL);
        return svgResponse(svg, "ready", READY_CACHE_CONTROL, 200, etag);
      } catch (error) {
        return outage(error, notice("The map can't be shown right now", "It will be back shortly."));
      }
    },

    async badge(req: NextRequest, context: Params): Promise<Response> {
      const badge = (b: BadgeInput, label: string | null = null) => renderBadge({ ...b, ...(label !== null ? { label } : {}) });
      let options: ReturnType<typeof parseBadgeQuery>;
      try {
        options = parseBadgeQuery(req.nextUrl.searchParams);
      } catch (error) {
        if (!(error instanceof OptionError)) throw error;
        return svgResponse(badge({ value: "wrong option", color: "neutral" }), "invalid", PENDING_CACHE_CONTROL, 400);
      }
      try {
        const found = await ctx.resolve(await request(req, context, options.ref));
        if (found.kind === "pending") return svgResponse(badge({ value: "mapping…", color: "neutral" }, options.label), "pending", PENDING_CACHE_CONTROL);
        if (found.kind === "unavailable" || (!found.snapshot.stats && options.metric !== "map"))
          return svgResponse(badge({ value: "not available", color: "neutral" }, options.label), "unavailable", UNAVAILABLE_CACHE_CONTROL);
        const svg = badge(badgeForMetric(options.metric, found.snapshot.stats ?? undefined), options.label);
        const etag = etagOf("badge", svg);
        if (etagMatches(req.headers.get("if-none-match"), etag)) return svgResponse("", "ready", READY_CACHE_CONTROL, 304, etag);
        return svgResponse(svg, "ready", READY_CACHE_CONTROL, 200, etag);
      } catch (error) {
        return outage(error, badge({ value: "unavailable", color: "neutral" }, options.label));
      }
    },
  };
}
