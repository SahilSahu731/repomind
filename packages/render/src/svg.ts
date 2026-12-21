import { FONT, truncateMiddle, type Layout, type PositionedEdge, type PositionedNode } from "@repomind/layout";
import { escapeXml } from "./escape";
import { DARK, LIGHT, MONO, SANS, type ThemeColors } from "./theme";

/**
 * Static SVG of a layout (05 §4.3, 02 §9, 02 §11) for embeds, OG images, and exports.
 * Safe by construction (07 T8): every piece of repository text goes through `escapeXml`,
 * and the output never contains scripts, `foreignObject`, event attributes, or external references.
 */

export interface SvgOptions {
  theme?: "light" | "dark" | "auto";
  /** Rendered width in px; the height follows the aspect ratio. Defaults to the layout width. */
  width?: number;
  /** Accessible title (`<title>` and `aria-label`). */
  title?: string;
  /** One muted line under the diagram, e.g. "repomind.dev · a1b2c3d · 2 days ago". */
  footer?: string;
  /** Space around the diagram (default 16). */
  padding?: number;
  /** Draw on a canvas at least this wide, with the diagram centered, so small ones aren't blown up. */
  minWidth?: number;
}

const FOOTER_HEIGHT = 28;

/** Numbers with at most one decimal and no trailing ".0", to keep output small. */
const num = (v: number): string => {
  const r = Math.round(v * 10) / 10;
  return Object.is(r, -0) ? "0" : String(r);
};

function css(c: ThemeColors): string {
  const rules = [
    `.bg{fill:${c.canvas}}`,
    `.t{fill:${c.text};font-family:${SANS};font-size:14px;font-weight:600}`,
    `.tf{fill:${c.text};font-family:${SANS};font-size:13px;font-weight:500}`,
    `.tm{fill:${c.muted};font-family:${SANS};font-size:11px}`,
    `.tp{fill:${c.text2};font-family:${MONO};font-size:12px}`,
    `.file{fill:${c.surface};stroke:${c.border}}`,
    `.pkg{fill:none;stroke:${c.external};stroke-dasharray:4 3}`,
    `.gx{fill:${c.subtle};stroke:${c.borderStrong}}`,
    `.chip{fill:${c.surface};fill-opacity:.85}`,
    `.e{fill:none;stroke:${c.edge}}`,
    `.ed{stroke-dasharray:6 4}`,
    `.et{stroke-dasharray:1 4;stroke-opacity:.6}`,
    `.ec{stroke:${c.cycle}}`,
    `.ea{stroke:${c.added}}`,
    `.er{stroke:${c.removed};stroke-dasharray:6 4;stroke-opacity:.7}`,
    `.m{fill:${c.edgeStrong}}`,
    `.mc{fill:${c.cycle}}`,
    `.ma{fill:${c.added}}`,
    `.na{stroke:${c.added};stroke-width:2}`,
    `.nr{stroke:${c.removed};stroke-dasharray:4 3;opacity:.7}`,
    `.nc{stroke:${c.changed};stroke-width:2}`,
    `.ny{stroke:${c.cycle};stroke-width:2}`,
    `.en{fill:${c.accentStrong}}`,
    `.hs{fill:${c.cycle}}`,
    `.ft{fill:${c.muted};font-family:${SANS};font-size:11px}`,
  ];
  c.groups.forEach((g, i) => rules.push(`.g${i}{fill:${g};fill-opacity:${c.tint};stroke:${g}}`));
  return rules.join("");
}

function styleBlock(theme: "light" | "dark" | "auto"): string {
  if (theme === "dark") return `<style>${css(DARK)}</style>`;
  if (theme === "light") return `<style>${css(LIGHT)}</style>`;
  return `<style>${css(LIGHT)}@media (prefers-color-scheme:dark){${css(DARK)}}</style>`;
}

function stateClass(n: PositionedNode): string {
  if (n.diff === "added") return " na";
  if (n.diff === "removed") return " nr";
  if (n.diff === "changed") return " nc";
  if (n.cycle && n.kind === "file") return " ny";
  return "";
}

const groupClass = (n: PositionedNode): string => (n.color >= 0 ? `g${n.color % 8}` : "gx");

function rect(x: number, y: number, w: number, h: number, r: number, cls: string): string {
  return `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}" rx="${r}" class="${cls}"/>`;
}

function text(x: number, y: number, cls: string, body: string, anchor?: "middle" | "end"): string {
  const a = anchor ? ` text-anchor="${anchor}"` : "";
  return `<text x="${num(x)}" y="${num(y)}" class="${cls}"${a}>${escapeXml(body)}</text>`;
}

const compact = (n: number): string =>
  n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : String(n);

function container(n: PositionedNode): string {
  const label = truncateMiddle(n.label, Math.max(40, n.width - 90), FONT.label);
  const parts = [rect(n.x, n.y, n.width, n.height, 12, `${groupClass(n)}${stateClass(n)}`)];
  parts.push(text(n.x + 12, n.y + 23, "t", label));
  parts.push(text(n.x + n.width - 12, n.y + 23, "tm", `${compact(n.count)} ${n.count === 1 ? "file" : "files"}`, "end"));
  return parts.join("");
}

function leaf(n: PositionedNode): string {
  switch (n.kind) {
    case "group":
    case "packages": {
      const chipText = compact(n.count);
      const chipW = Math.max(22, chipText.length * 7 + 12);
      const label = truncateMiddle(n.label, n.width - chipW - 40, FONT.label);
      const cy = n.y + n.height / 2;
      return (
        // Solid underneath: the tint is see-through, and arrows behind the box would cross its label.
        rect(n.x, n.y, n.width, n.height, 12, "bg") +
        rect(n.x, n.y, n.width, n.height, 12, `${n.kind === "packages" ? "gx" : groupClass(n)}${stateClass(n)}`) +
        text(n.x + 16, cy + 5, "t", label) +
        rect(n.x + n.width - chipW - 12, cy - 10, chipW, 20, 10, "chip") +
        text(n.x + n.width - 12 - chipW / 2, cy + 4, "tm", chipText, "middle")
      );
    }
    case "file": {
      const label = truncateMiddle(n.label, n.width - 24, FONT.fileLabel);
      let out = rect(n.x, n.y, n.width, n.height, 4, `file${stateClass(n)}`);
      out += text(n.x + 12, n.y + (n.sublabel ? 19 : 27), "tf", label);
      if (n.sublabel) out += text(n.x + 12, n.y + 34, "tm", truncateMiddle(n.sublabel, n.width - 24, FONT.caption));
      if (n.entry) out += `<circle cx="${num(n.x)}" cy="${num(n.y + n.height / 2)}" r="4" class="en"/>`;
      if (n.hotspot) out += `<circle cx="${num(n.x + n.width - 8)}" cy="${num(n.y + 8)}" r="3" class="hs"/>`;
      return out;
    }
    case "package":
    case "more": {
      const label = truncateMiddle(n.label, n.width - 20, FONT.mono);
      return (
        rect(n.x, n.y, n.width, n.height, n.height / 2, `pkg${stateClass(n)}`) +
        text(n.x + n.width / 2, n.y + n.height / 2 + 4, n.kind === "more" ? "tm" : "tp", label, "middle")
      );
    }
  }
}

function edgePath(e: PositionedEdge): string {
  if (e.points.length < 2) return "";
  const cls = ["e"];
  if (e.diff === "removed") cls.push("er");
  else if (e.diff === "added") cls.push("ea");
  else if (e.cycle) cls.push("ec");
  if (e.typeOnly) cls.push("et");
  else if (e.dynamicOnly && e.diff !== "removed") cls.push("ed");
  const marker = e.diff === "added" ? "aa" : e.cycle && !e.diff ? "ac" : "a";
  const width = e.count > 1 ? Math.min(6, 1 + Math.log2(e.count)) : 1.25;
  const d = e.points.map(([x, y], i) => `${i ? "L" : "M"}${num(x)} ${num(y)}`).join("");
  return `<path d="${d}" class="${cls.join(" ")}" stroke-width="${num(width)}" marker-end="url(#${marker})"/>`;
}

const MARKERS =
  `<defs>` +
  [
    ["a", "m"],
    ["ac", "mc"],
    ["aa", "ma"],
  ]
    .map(
      ([id, cls]) =>
        `<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0L10 5L0 10z" class="${cls}"/></marker>`,
    )
    .join("") +
  `</defs>`;

export function renderSvg(layout: Layout, options: SvgOptions = {}): string {
  const theme = options.theme ?? "auto";
  const pad = options.padding ?? 16;
  const footerH = options.footer ? FOOTER_HEIGHT : 0;
  const natural = Math.max(1, layout.width + pad * 2);
  const w = Math.max(natural, options.minWidth ?? 0);
  const left = pad + (w - natural) / 2;
  const h = Math.max(1, layout.height + pad * 2 + footerH);
  const outW = options.width ?? w;
  const outH = Math.round((outW * h) / w);
  const title = options.title ?? "Architecture map";

  const containers: string[] = [];
  const leaves: string[] = [];
  for (const n of layout.nodes) (n.expanded ? containers : leaves).push(n.expanded ? container(n) : leaf(n));
  const edges = layout.edges.map(edgePath);

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${num(outW)}" height="${outH}" viewBox="0 0 ${num(w)} ${num(h)}" role="img" aria-label="${escapeXml(title)}">` +
    `<title>${escapeXml(title)}</title>` +
    styleBlock(theme) +
    MARKERS +
    `<rect width="100%" height="100%" class="bg"/>` +
    `<g transform="translate(${num(left)} ${pad})">` +
    containers.join("") +
    edges.join("") +
    leaves.join("") +
    `</g>` +
    (options.footer ? text(pad, h - 10, "ft", options.footer) : "") +
    `</svg>`
  );
}
