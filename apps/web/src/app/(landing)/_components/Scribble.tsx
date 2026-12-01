/** An accent phrase with a hand-drawn orange underline. */
export function Scribble({ children }: { children: React.ReactNode }) {
  return (
    <em className="lx-scribble">
      {children}
      <svg viewBox="0 0 200 12" preserveAspectRatio="none" aria-hidden="true">
        <path d="M2 8 C 40 3, 90 2, 130 6 S 185 10, 198 4" />
      </svg>
    </em>
  );
}
