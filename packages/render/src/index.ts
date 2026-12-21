/**
 * @repomind/render — static renderers for RepoMind graphs (05 §4.3–4.6): SVG, Mermaid, DOT, JSON,
 * and badges. Browser-safe; PNG lives in `@repomind/render/png` (Node only).
 */
export { dotString, escapeXml, mermaidLabel, stripControl } from "./escape";
export { renderSvg, type SvgOptions } from "./svg";
export { renderDiagramSvg, type DiagramOptions } from "./diagram";
export {
  EMBED_MAX_ITEMS,
  renderEmbedSvg,
  renderMessageSvg,
  scopeGraph,
  trimVisible,
  type EmbedOptions,
  type EmbedTheme,
  type MessageOptions,
} from "./embed";
export { codeSpan, renderDiffMarkdown } from "./diffMarkdown";
export { renderMermaid, type MermaidOptions, type MermaidResult } from "./mermaid";
export { exportJson, renderDot } from "./dot";
export {
  BADGE_COLORS,
  badgeForMetric,
  badgeWidths,
  formatCount,
  renderBadge,
  verdanaWidth,
  type BadgeColor,
  type BadgeInput,
  type BadgeMetric,
} from "./badge/badge";
export { DARK, LIGHT, MONO, SANS, type ThemeColors } from "./theme";
