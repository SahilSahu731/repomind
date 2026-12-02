import { Fragment } from "react";

/**
 * Splits plain text into masked words that rise in one after another when the nearest
 * `data-reveal="words"` ancestor scrolls into view. `start` offsets the stagger index so
 * several SplitWords in one heading read as a single sentence.
 */
export function SplitWords({ text, start = 0, className }: { text: string; start?: number; className?: string }) {
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <span className={className ? `lx-words ${className}` : "lx-words"}>
      {words.map((w, n) => (
        <Fragment key={n}>
          <span className="lx-word" style={{ "--i": start + n } as React.CSSProperties}>
            <span>{w}</span>
          </span>
          {n < words.length - 1 ? " " : null}
        </Fragment>
      ))}
    </span>
  );
}
