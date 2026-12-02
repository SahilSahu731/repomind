import { CycleGlyph, HotspotGlyph, ParseGlyph, TraceGlyph } from "../icons/Glyphs";

/**
 * Glass "findings" floating around the headline: the kind of answer a map gives you.
 * They drift on their own and shift with the pointer at different depths (--depth).
 * Decorative; the same facts are stated in the page copy.
 */
const CHIPS = [
  { cls: "is-a", tone: "sky", Glyph: TraceGlyph, label: "lib/auth.ts", value: "imported by 3 files", depth: 18 },
  { cls: "is-b", tone: "red", Glyph: CycleGlyph, label: "Cycle found", value: "auth.ts ⇄ db.ts", depth: 28 },
  { cls: "is-c", tone: "coral", Glyph: ParseGlyph, label: "sindresorhus/ky", value: "312 imports parsed", depth: 22 },
  { cls: "is-d", tone: "amber", Glyph: HotspotGlyph, label: "Hotspot", value: "lib/utils.ts · 5 dependents", depth: 14 },
] as const;

export function HeroChips() {
  return (
    <div className="lx-chips" aria-hidden="true">
      {CHIPS.map(({ cls, tone, Glyph, label, value, depth }, n) => (
        <div key={cls} className={`lx-chip ${cls} tone-${tone}`} style={{ "--depth": depth, "--n": n } as React.CSSProperties}>
          <div className="lx-chip-inner">
            <Glyph size={18} className="lx-chip-glyph" />
            <span>
              <b>{label}</b>
              <i>{value}</i>
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}
