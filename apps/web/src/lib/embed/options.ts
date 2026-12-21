/**
 * Options of `embed.svg` and `badge.svg` (RM-0901, RM-0903), and the snippets that use them
 * (RM-0904). Shared by the endpoints and the builder page, so the two can't disagree.
 */

export const EMBED_THEMES = ["auto", "light", "dark"] as const;
export type EmbedThemeOption = (typeof EMBED_THEMES)[number];
export const HIDE_KINDS = ["tests", "stories", "config", "types", "generated", "assets"] as const;
export type HideKind = (typeof HIDE_KINDS)[number];
export const DEFAULT_HIDDEN: readonly HideKind[] = ["tests", "stories", "config"];
export const BADGE_METRICS = ["files", "cycles", "packages", "map"] as const;
export type BadgeMetricOption = (typeof BADGE_METRICS)[number];
export const WIDTH = { min: 400, max: 1200, default: 800 } as const;
export const MAX_DEPTH = 5;
export const MAX_LABEL = 40;
const MAX_FOCUS = 300;

export interface EmbedQuery {
  theme: EmbedThemeOption;
  width: number;
  depth: number | null;
  /** Folder path without slashes at either end; empty for the whole repository. */
  focus: string;
  hide: readonly HideKind[];
  /** Branch, tag, or commit; empty for the default branch. */
  ref: string;
}

export interface BadgeQuery {
  metric: BadgeMetricOption;
  label: string | null;
  ref: string;
}

export const DEFAULT_EMBED: EmbedQuery = { theme: "auto", width: WIDTH.default, depth: null, focus: "", hide: DEFAULT_HIDDEN, ref: "" };

/** A wrong option. The message is shown in the image. */
export class OptionError extends Error {}

const oneOf = <T extends string>(name: string, value: string | null, allowed: readonly T[], fallback: T): T => {
  if (value === null || value === "") return fallback;
  if (!(allowed as readonly string[]).includes(value)) throw new OptionError(`${name} must be one of: ${allowed.join(", ")}.`);
  return value as T;
};

function integer(name: string, value: string | null, min: number, max: number): number | null {
  if (value === null || value === "") return null;
  const n = /^\d{1,5}$/.test(value) ? Number(value) : Number.NaN;
  if (!(n >= min && n <= max)) throw new OptionError(`${name} must be a whole number from ${min} to ${max}.`);
  return n;
}

const hasControl = (s: string) => /[\x00-\x1f\x7f]/.test(s);

/** Unknown parameters are ignored, so `&v=2` can be used to get past an image cache. */
export function parseEmbedQuery(q: URLSearchParams): EmbedQuery {
  const focus = (q.get("focus") ?? "").replace(/^\/+|\/+$/g, "");
  if (focus.length > MAX_FOCUS || hasControl(focus) || focus.split("/").some((p) => p === "." || p === ".."))
    throw new OptionError("focus must be a folder path, such as src/server.");
  const rawHide = q.get("hide");
  let hide: readonly HideKind[] = DEFAULT_HIDDEN;
  if (rawHide) {
    const wanted = new Set(rawHide === "none" ? [] : rawHide.split(","));
    for (const k of wanted) oneOf("hide", k || "?", HIDE_KINDS, "tests");
    hide = HIDE_KINDS.filter((k) => wanted.has(k));
  }
  return {
    theme: oneOf("theme", q.get("theme"), EMBED_THEMES, "auto"),
    width: integer("width", q.get("width"), WIDTH.min, WIDTH.max) ?? WIDTH.default,
    depth: integer("depth", q.get("depth"), 1, MAX_DEPTH),
    focus,
    hide,
    ref: q.get("ref") ?? "",
  };
}

export function parseBadgeQuery(q: URLSearchParams): BadgeQuery {
  const label = q.get("label");
  if (label !== null && (label.length > MAX_LABEL || hasControl(label))) throw new OptionError(`label must be at most ${MAX_LABEL} characters.`);
  return { metric: oneOf("metric", q.get("metric"), BADGE_METRICS, "map"), label, ref: q.get("ref") ?? "" };
}

/** The query string for an embed, with defaults left out. */
export function embedSearch(o: EmbedQuery): string {
  const q = new URLSearchParams();
  if (o.theme !== "auto") q.set("theme", o.theme);
  if (o.width !== WIDTH.default) q.set("width", String(o.width));
  if (o.depth !== null) q.set("depth", String(o.depth));
  if (o.focus) q.set("focus", o.focus);
  if (o.hide.join() !== DEFAULT_HIDDEN.join()) q.set("hide", o.hide.join(",") || "none");
  if (o.ref) q.set("ref", o.ref);
  const s = q.toString();
  return s ? `?${s}` : "";
}

export function badgeSearch(o: BadgeQuery): string {
  const q = new URLSearchParams();
  if (o.metric !== "map") q.set("metric", o.metric);
  if (o.label) q.set("label", o.label);
  if (o.ref) q.set("ref", o.ref);
  const s = q.toString();
  return s ? `?${s}` : "";
}

export interface Snippets {
  markdown: string;
  html: string;
  badge: string;
}

const attr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/**
 * Copyable snippets (02 §11). `owner` and `repo` are validated GitHub names and every option is
 * percent-encoded, so nothing here can break out of the Markdown or HTML.
 */
export function snippets(site: string, owner: string, repo: string, embed: EmbedQuery, badge: BadgeQuery): Snippets {
  const name = `${owner}/${repo}`;
  const base = `${site}/${name}`;
  const map = `${base}?ref=embed`;
  const image = (theme: EmbedThemeOption) => attr(`${base}/embed.svg${embedSearch({ ...embed, theme })}`);
  return {
    markdown: `[![Architecture map of ${name}](${base}/embed.svg${embedSearch(embed)})](${map})`,
    html: [
      `<a href="${attr(map)}">`,
      `  <picture>`,
      `    <source media="(prefers-color-scheme: dark)" srcset="${image("dark")}">`,
      `    <img alt="Architecture map of ${name}" src="${image("light")}">`,
      `  </picture>`,
      `</a>`,
    ].join("\n"),
    badge: `[![RepoMind map of ${name}](${base}/badge.svg${badgeSearch(badge)})](${map})`,
  };
}
