import { SplitWords } from "../motion/SplitWords";

interface SectionHeadProps {
  /** For `aria-labelledby` on the section. */
  id?: string;
  index: string;
  label: string;
  /** Plain words, then an accent phrase rendered in the serif italic. */
  title: string;
  accent?: string;
  lede?: React.ReactNode;
  as?: "h1" | "h2";
}

/** "01 — Label" eyebrow, a two-tone headline that rises in word by word, and an optional lede. */
export function SectionHead({ index, label, title, accent, lede, id, as: Tag = "h2" }: SectionHeadProps) {
  const count = title.split(/\s+/).length;
  return (
    <header className="lx-head">
      <div>
        <p className="lx-eyebrow" data-reveal="fade">
          <b>{index}</b>
          <i />
          <span data-scramble>{label}</span>
        </p>
        <Tag className="lx-h2" data-reveal="words" id={id}>
          <SplitWords text={title} />
          {accent && (
            <>
              {" "}
              <SplitWords text={accent} start={count} className="lx-serif" />
            </>
          )}
        </Tag>
      </div>
      {lede && (
        <p className="lx-lede" data-reveal style={{ "--d": 200 } as React.CSSProperties}>
          {lede}
        </p>
      )}
    </header>
  );
}
