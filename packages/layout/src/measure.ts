/**
 * Approximate text measurement for Inter / system sans fonts, used to size
 * boxes and middle-truncate labels the same way in Node and the browser
 * (no canvas, no DOM). Widths are in em; multiply by the font size.
 */
const NARROW = new Set([..."ijl.,:;'|!`"]);
const SEMI_NARROW = new Set([...'frt()[]{}/\\ "-']);
const WIDE = new Set([..."mwMW@%"]);

function charEm(ch: string): number {
  if (NARROW.has(ch)) return 0.28;
  if (SEMI_NARROW.has(ch)) return 0.4;
  if (WIDE.has(ch)) return 0.86;
  if (ch >= "A" && ch <= "Z") return 0.68;
  if (ch >= "0" && ch <= "9") return 0.6;
  if (ch === "_") return 0.5;
  // Lowercase, other ASCII, and non-Latin text (CJK is wider; round up).
  return ch.charCodeAt(0) > 0x2e80 ? 1 : 0.55;
}

export interface TextStyle {
  size: number;
  /** Semibold text is about 4% wider. */
  bold?: boolean;
  /** Monospace: every character is 0.6 em. */
  mono?: boolean;
}

export function textWidth(text: string, style: TextStyle): number {
  let em = 0;
  for (const ch of text) em += style.mono ? 0.6 : charEm(ch);
  return em * style.size * (style.bold ? 1.04 : 1);
}

/**
 * Shortens `text` to fit `maxWidth` by cutting the middle (`src/…/Button.tsx`),
 * keeping slightly more of the end, where the file name is.
 */
export function truncateMiddle(text: string, maxWidth: number, style: TextStyle): string {
  if (textWidth(text, style) <= maxWidth) return text;
  const chars = [...text];
  const ellipsis = "…";
  let keep = chars.length - 1;
  while (keep > 1) {
    const head = Math.floor(keep * 0.4);
    const tail = keep - head;
    const candidate = chars.slice(0, head).join("") + ellipsis + chars.slice(chars.length - tail).join("");
    if (textWidth(candidate, style) <= maxWidth) return candidate;
    keep--;
  }
  return ellipsis;
}

/** Node sizes from the design system (05 §4.2, 02 §9.1). */
export const NODE_SIZE = {
  file: { width: 180, height: 44 },
  group: { minWidth: 160, maxWidth: 280, height: 56 },
  package: { width: 140, height: 28 },
  /** Header bar of an expanded group. */
  groupHeader: 36,
  groupPadding: 16,
} as const;

export const FONT = {
  label: { size: 14, bold: true } satisfies TextStyle,
  fileLabel: { size: 13 } satisfies TextStyle,
  caption: { size: 11 } satisfies TextStyle,
  mono: { size: 12, mono: true } satisfies TextStyle,
} as const;

/** Width of a collapsed folder box: its label plus the file-count chip, within the min and max. */
export function groupWidth(label: string, count: number): number {
  const chip = textWidth(`${count}`, FONT.caption) + 16;
  const width = 16 + textWidth(label, FONT.label) + 8 + chip + 16;
  return Math.round(Math.min(NODE_SIZE.group.maxWidth, Math.max(NODE_SIZE.group.minWidth, width)));
}
