/**
 * Analytics (RM-0614, 05 §18, ADR-014): PostHog in cookieless mode. No cookies, no storage;
 * the distinct id lives in memory for one page session. `track()` refuses anything about a
 * private repository: names and paths of private code never leave the browser.
 */

export const EVENTS = [
  "map_viewed",
  "map_action",
  "share_link_copied",
  "embed_snippet_copied",
  "export_downloaded",
  "language_requested",
  "wrong_edge_reported",
  "analysis_requested",
  "analysis_finished",
  // Funnel (RM-0807, 09 §9): visitors, then calls to action on the landing and explore pages.
  "$pageview",
  "install_cta_clicked",
  "repo_submitted",
  "explore_card_clicked",
] as const;
export type EventName = (typeof EVENTS)[number];

export interface TrackContext {
  /** The repo on screen; private repos send only the event name and non-identifying numbers. */
  repo?: { owner: string; name: string; isPrivate: boolean } | null;
}

/** Properties that may name code (repo, paths, refs). Stripped for private repos. */
const IDENTIFYING = /^(repo|owner|name|path|file|target|ref|from|to|sel|focus|query|url|referrer)$/i;

export type Sender = (body: { event: string; properties: Record<string, unknown> }) => void;

/** Pure: builds the payload, or null when nothing may be sent. Exported for tests. */
export function buildEvent(
  event: EventName,
  props: Record<string, unknown>,
  ctx: TrackContext,
): { event: string; properties: Record<string, unknown> } | null {
  if (!EVENTS.includes(event)) return null;
  const properties: Record<string, unknown> = {};
  const isPrivate = ctx.repo?.isPrivate === true;
  for (const [k, v] of Object.entries(props)) {
    if (isPrivate && (IDENTIFYING.test(k) || (typeof v === "string" && v.includes("/")))) continue;
    properties[k] = v;
  }
  if (ctx.repo && !isPrivate) properties.repo = `${ctx.repo.owner}/${ctx.repo.name}`;
  properties.private = isPrivate;
  return { event, properties };
}

/** Single-segment pages and `/-/…` are ours; any other path with two segments is a map (05 §10.2). */
export function isMapPath(pathname: string): boolean {
  const parts = pathname.split("/").filter(Boolean);
  return parts.length >= 2 && parts[0] !== "-";
}

/**
 * `$pageview` properties. Map URLs can name a private repository, so map views send no URL: the
 * map's own `map_viewed` event carries the repo when it is public (05 §18).
 */
export function pageviewProperties(pathname: string, search: string, referrer: string): Record<string, unknown> {
  const source = detectSource(search, referrer);
  if (isMapPath(pathname)) return { page_type: "map", source, $current_url: null };
  return { page_type: pathname === "/" ? "landing" : (pathname.split("/").filter(Boolean)[pathname.startsWith("/-/") ? 1 : 0] ?? "other"), source };
}

/**
 * The URL PostHog records with an event: never for private repos or when the caller opted out
 * with `$current_url: null`.
 */
export function eventUrl(properties: Record<string, unknown>, href: string): string | undefined {
  if (properties.private === true) return undefined;
  if ("$current_url" in properties) return typeof properties.$current_url === "string" ? properties.$current_url : undefined;
  return href;
}

/** Where the visitor came from: `?ref=` first, then the referrer's host. */
export function detectSource(search: string, referrer: string): string {
  const ref = new URLSearchParams(search).get("ref");
  if (ref && /^[a-z0-9_-]{1,32}$/i.test(ref)) return ref.toLowerCase();
  if (!referrer) return "direct";
  try {
    const host = new URL(referrer).hostname.replace(/^www\./, "");
    if (host === "github.com") return "github";
    return host || "direct";
  } catch {
    return "direct";
  }
}

let sessionId: string | null = null;
function posthogSender(): Sender | null {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key || typeof window === "undefined") return null;
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://eu.i.posthog.com";
  sessionId ??= crypto.randomUUID();
  return ({ event, properties }) => {
    const url = eventUrl(properties, location.origin + location.pathname);
    const { $current_url: _drop, ...rest } = properties;
    const body = JSON.stringify({
      api_key: key,
      event,
      distinct_id: sessionId,
      properties: { ...rest, $process_person_profile: false, ...(url ? { $current_url: url } : {}) },
    });
    try {
      if (!navigator.sendBeacon?.(`${host}/i/v0/e/`, new Blob([body], { type: "application/json" }))) {
        void fetch(`${host}/i/v0/e/`, { method: "POST", body, keepalive: true, headers: { "Content-Type": "application/json" } }).catch(() => {});
      }
    } catch {
      // Analytics never breaks the page.
    }
  };
}

export function track(event: EventName, props: Record<string, unknown> = {}, ctx: TrackContext = {}, send: Sender | null = posthogSender()): void {
  const payload = buildEvent(event, props, ctx);
  if (payload && send) send(payload);
}
