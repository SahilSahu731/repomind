/**
 * RepoMind's own glyph set: drawn on a 24px grid with a 1.5 stroke, built from the same
 * vocabulary as the maps (nodes, edges, rings). Every path has pathLength=1 so CSS can
 * draw them in with stroke-dashoffset.
 */

interface GlyphProps {
  size?: number;
  className?: string;
}

function Svg({ size = 20, className, children, viewBox = "0 0 24 24" }: GlyphProps & { children: React.ReactNode; viewBox?: string }) {
  return (
    <svg viewBox={viewBox} width={size} height={size} className={className ? `lx-glyph ${className}` : "lx-glyph"} aria-hidden="true" focusable="false">
      {children}
    </svg>
  );
}

export const ArrowGlyph = (p: GlyphProps) => (
  <Svg {...p} className={`lx-arrow ${p.className ?? ""}`}>
    <path pathLength={1} d="M3.5 12h16" />
    <path pathLength={1} d="M14 6.5 19.5 12 14 17.5" />
  </Svg>
);

/** A lens with a node in it: search, in map terms. */
export const SearchGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <circle pathLength={1} cx="10.5" cy="10.5" r="6.5" />
    <path pathLength={1} d="m15.5 15.5 5 5" />
    <circle className="fill" cx="10.5" cy="10.5" r="1.75" />
  </Svg>
);

/** One node, edges leaving it: follow what a file touches. */
export const TraceGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <circle pathLength={1} cx="6" cy="12" r="2.5" />
    <path pathLength={1} d="M8.5 12h7" />
    <path pathLength={1} d="M8 10.4c3-3.4 5.5-4.4 8-4.4" />
    <path pathLength={1} d="M8 13.6c3 3.4 5.5 4.4 8 4.4" />
    <circle className="fill" cx="18" cy="6" r="1.75" />
    <circle className="fill" cx="18" cy="12" r="1.75" />
    <circle className="fill" cx="18" cy="18" r="1.75" />
  </Svg>
);

/** Two files leaning on each other. */
export const CycleGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <circle pathLength={1} cx="5.5" cy="12" r="2.5" />
    <circle pathLength={1} cx="18.5" cy="12" r="2.5" />
    <path pathLength={1} d="M7.5 10.2C10 6.8 14 6.8 16.5 10.2" />
    <path pathLength={1} d="M16.5 13.8C14 17.2 10 17.2 7.5 13.8" />
    <path pathLength={1} d="m14.2 9.6 2.3.6.4-2.4" />
    <path pathLength={1} d="m9.8 14.4-2.3-.6-.4 2.4" />
  </Svg>
);

/** Heat rings around the file everything leans on. */
export const HotspotGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <circle className="fill" cx="12" cy="12" r="2.25" />
    <path pathLength={1} d="M12 6.5a5.5 5.5 0 0 1 5.5 5.5" />
    <path pathLength={1} d="M12 17.5A5.5 5.5 0 0 1 6.5 12" />
    <path pathLength={1} d="M20.5 12A8.5 8.5 0 0 1 12 20.5" />
    <path pathLength={1} d="M3.5 12A8.5 8.5 0 0 1 12 3.5" />
  </Svg>
);

export const CopyGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <rect pathLength={1} x="8.5" y="8.5" width="11" height="11" rx="2.5" />
    <path pathLength={1} d="M15.5 5.5v-.5a2 2 0 0 0-2-2H6a2.5 2.5 0 0 0-2.5 2.5v7.5a2 2 0 0 0 2 2h.5" />
  </Svg>
);

export const CheckGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <path pathLength={1} d="m4.5 12.5 4.5 4.5 10.5-10.5" />
  </Svg>
);

export const PlusGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <path pathLength={1} d="M12 4.5v15" className="lx-plus-v" />
    <path pathLength={1} d="M4.5 12h15" />
  </Svg>
);

/** Six-armed asterisk used as a quiet marker. */
export const SparkGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <path pathLength={1} d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9" />
  </Svg>
);

export const StarGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <path pathLength={1} d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" />
  </Svg>
);

export const ForkGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <circle pathLength={1} cx="6" cy="5" r="2" />
    <circle pathLength={1} cx="18" cy="5" r="2" />
    <circle pathLength={1} cx="12" cy="19" r="2" />
    <path pathLength={1} d="M6 7v1.5a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V7M12 11.5V17" />
  </Svg>
);

/* ── Pipeline stages ──────────────────────────────── */

export const CloneGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <circle pathLength={1} cx="6" cy="6" r="2" />
    <circle pathLength={1} cx="6" cy="18" r="2" />
    <circle pathLength={1} cx="18" cy="9" r="2" />
    <path pathLength={1} d="M6 8v8M16.2 10.2C12 12 8 12.5 6.8 16" />
  </Svg>
);

export const ParseGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <path pathLength={1} d="M8 4.5c-2 0-2.5 1-2.5 3v2c0 1.5-.8 2.5-2 2.5 1.2 0 2 1 2 2.5v2c0 2 .5 3 2.5 3" />
    <path pathLength={1} d="M16 4.5c2 0 2.5 1 2.5 3v2c0 1.5.8 2.5 2 2.5-1.2 0-2 1-2 2.5v2c0 2-.5 3-2.5 3" />
    <path pathLength={1} d="M10 12h4" />
  </Svg>
);

export const ResolveGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <path pathLength={1} d="M3.5 6.5h5c3 0 4 5.5 7 5.5M3.5 17.5h5c3 0 4-5.5 7-5.5" />
    <circle pathLength={1} cx="18" cy="12" r="2.5" />
  </Svg>
);

export const LayoutGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <rect pathLength={1} x="9" y="3.5" width="6" height="4" rx="1.2" />
    <rect pathLength={1} x="3.5" y="16.5" width="6" height="4" rx="1.2" />
    <rect pathLength={1} x="14.5" y="16.5" width="6" height="4" rx="1.2" />
    <path pathLength={1} d="M12 7.5v4.5M6.5 16.5V14a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v2.5" />
  </Svg>
);

export const RenderGlyph = (p: GlyphProps) => (
  <Svg {...p}>
    <rect pathLength={1} x="3.5" y="4.5" width="17" height="15" rx="2.5" />
    <path pathLength={1} d="m7 15 3.5-3.5 2.5 2.5 4-4" />
  </Svg>
);

/** GitHub's mark, used only where we link to GitHub. */
export function GitHubMark({ size = 18, className }: GlyphProps) {
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} className={className} aria-hidden="true" focusable="false" fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
    </svg>
  );
}
