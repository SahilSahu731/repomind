import type { GraphSummary } from "@repomind/core/graph";
import { escapeXml } from "../escape";
import { VERDANA_11_ASCII, VERDANA_11_FALLBACK } from "./verdana";

/** Shields-style flat badges (05 §4.5, 02 §11): 20 px tall, "repomind" on ink, the value on a status color. */

export const BADGE_COLORS = {
  ink: "#141413",
  success: "#2F7D4F",
  warning: "#8F5B00",
  accent: "#A8492A",
  info: "#2F6FA8",
  neutral: "#5F6875",
} as const;

export type BadgeColor = Exclude<keyof typeof BADGE_COLORS, "ink"> | `#${string}`;

export interface BadgeInput {
  label?: string;
  value: string;
  color?: BadgeColor;
}

/** Text width in 11 px Verdana, as shields.io measures it. */
export function verdanaWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0)!;
    w += code >= 32 && code <= 126 ? VERDANA_11_ASCII[code - 32]! : VERDANA_11_FALLBACK;
  }
  return w;
}

/** Shields rounds widths down, then up to an odd number, for pixel-grid alignment. */
const preferredWidth = (text: string): number => {
  const w = Math.floor(verdanaWidth(text));
  return w % 2 === 0 ? w + 1 : w;
};

export function badgeWidths(label: string, value: string): { left: number; right: number; total: number } {
  const left = label ? preferredWidth(label) + 10 : 0;
  const right = preferredWidth(value) + 10;
  return { left, right, total: left + right };
}

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function resolveColor(color: BadgeColor | undefined): string {
  if (!color) return BADGE_COLORS.info;
  if (color.startsWith("#")) return HEX.test(color) ? color : BADGE_COLORS.neutral;
  return BADGE_COLORS[color as keyof typeof BADGE_COLORS] ?? BADGE_COLORS.neutral;
}

export function renderBadge(input: BadgeInput): string {
  const label = input.label ?? "repomind";
  const value = input.value;
  const color = resolveColor(input.color);
  const { left, right, total } = badgeWidths(label, value);
  const a11y = escapeXml(label ? `${label}: ${value}` : value);
  // Text is drawn at 10× and scaled down, as shields.io does, for crisp hinting.
  const textEl = (body: string, offset: number, width: number): string => {
    const x = (offset + width / 2) * 10;
    const len = (width - 10) * 10;
    const safe = escapeXml(body);
    return (
      `<text aria-hidden="true" x="${x}" y="150" fill="#010101" fill-opacity=".3" transform="scale(.1)" textLength="${len}">${safe}</text>` +
      `<text x="${x}" y="140" transform="scale(.1)" fill="#fff" textLength="${len}">${safe}</text>`
    );
  };
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="20" role="img" aria-label="${a11y}">` +
    `<title>${a11y}</title>` +
    `<linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient>` +
    `<clipPath id="r"><rect width="${total}" height="20" rx="3" fill="#fff"/></clipPath>` +
    `<g clip-path="url(#r)">` +
    (left ? `<rect width="${left}" height="20" fill="${BADGE_COLORS.ink}"/>` : "") +
    `<rect x="${left}" width="${right}" height="20" fill="${color}"/>` +
    `<rect width="${total}" height="20" fill="url(#s)"/></g>` +
    `<g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" text-rendering="geometricPrecision" font-size="110">` +
    (left ? textEl(label, 0, left) : "") +
    textEl(value, left, right) +
    `</g></svg>`
  );
}

/** "2.4k", "12k", "1.2M": short counts for badges. */
export function formatCount(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  if (n < 1_000_000) return `${Math.round(n / 1000)}k`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
}

export type BadgeMetric = "files" | "cycles" | "packages" | "map";

/** The badge for a metric (05 §4.5). */
export function badgeForMetric(
  metric: BadgeMetric,
  summary?: Pick<GraphSummary, "files" | "cycles" | "packages">,
): Required<BadgeInput> {
  const plural = (n: number, word: string): string => `${formatCount(n)} ${word}${n === 1 ? "" : "s"}`;
  switch (metric) {
    case "files":
      return { label: "repomind", value: plural(summary?.files ?? 0, "file"), color: "info" };
    case "cycles": {
      const n = summary?.cycles ?? 0;
      return { label: "repomind", value: plural(n, "cycle"), color: n === 0 ? "success" : "warning" };
    }
    case "packages":
      return { label: "repomind", value: plural(summary?.packages ?? 0, "package"), color: "info" };
    case "map":
      return { label: "repomind", value: "view map", color: "accent" };
  }
}
