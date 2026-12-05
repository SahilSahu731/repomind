/**
 * Full-screen loading state: the RepoMind mark, small, turning slowly while
 * its four linked squares light up one after another around the ring.
 */
export function AppLoader({ label = "Loading" }: { label?: string }) {
  return (
    <div className="grid min-h-svh place-items-center text-[var(--rm-text)]" role="status" aria-live="polite">
      <svg viewBox="0 0 40 40" className="rm-loader size-10" fill="none" aria-hidden="true">
        <path
          className="rm-loader-link"
          d="M18 13h4M27 18v4M22 27h-4M13 22v-4"
          stroke="currentColor"
          strokeWidth="2"
        />
        {/* Clockwise from top-left, so the light travels round the mark. */}
        <rect className="rm-loader-sq" x="8" y="8" width="10" height="10" fill="currentColor" />
        <rect className="rm-loader-sq" x="22" y="8" width="10" height="10" fill="currentColor" />
        <rect className="rm-loader-sq" x="22" y="22" width="10" height="10" fill="currentColor" />
        <rect className="rm-loader-sq" x="8" y="22" width="10" height="10" fill="currentColor" />
      </svg>
      <span className="sr-only">{label}…</span>
    </div>
  );
}
