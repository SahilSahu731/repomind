import { PlusGlyph } from "../icons/Glyphs";

/**
 * Hairline rows built on native <details>, so they work without JavaScript. Browsers that
 * support `::details-content` animate the height; the rest just open.
 */
export function Accordion({ items, openFirst = false }: { items: [string, React.ReactNode][]; openFirst?: boolean }) {
  return (
    <div className="lx-acc">
      {items.map(([q, a], n) => (
        <details key={q} className="lx-acc-row" open={openFirst && n === 0} data-reveal style={{ "--d": n * 70 } as React.CSSProperties}>
          <summary>
            <span className="lx-acc-n">{String(n + 1).padStart(2, "0")}</span>
            <span className="lx-acc-q">{q}</span>
            <PlusGlyph size={20} className="lx-acc-icon" />
          </summary>
          <div className="lx-acc-a">
            <p>{a}</p>
          </div>
        </details>
      ))}
    </div>
  );
}
