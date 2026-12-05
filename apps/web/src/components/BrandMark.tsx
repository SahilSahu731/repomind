import type { CSSProperties } from "react";

/** The brand orange (Claude-style terracotta). */
export const BRAND_ORANGE = "#D97757";

interface BrandMarkProps {
  className?: string;
  style?: CSSProperties;
  /** Crop to the squares (no padding): for the logo and icons. */
  tight?: boolean;
}

/**
 * The RepoMind mark: four rounded squares in a square, linked by short connectors (files and
 * their imports). Transparent. One diagonal pair and the links are drawn in `currentColor`
 * (white on the dark site); the other diagonal pair is the brand orange.
 */
export function BrandMark({ className = "", style, tight = false }: BrandMarkProps) {
  return (
    <svg viewBox={tight ? "7 7 26 26" : "0 0 40 40"} className={className} style={style} aria-hidden="true" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M18 13h4M13 18v4M27 18v4M18 27h4" stroke="currentColor" strokeWidth="1.8" />
      <rect x="8" y="8" width="10" height="10" rx="2.4" fill="currentColor" />
      <rect x="22" y="8" width="10" height="10" rx="2.4" fill={BRAND_ORANGE} />
      <rect x="8" y="22" width="10" height="10" rx="2.4" fill={BRAND_ORANGE} />
      <rect x="22" y="22" width="10" height="10" rx="2.4" fill="currentColor" />
    </svg>
  );
}
