import { CycleGlyph, HotspotGlyph, TraceGlyph } from "../icons/Glyphs";
import { SectionHead } from "../ui/SectionHead";
import { CycleArt, HotspotArt, TraceArt } from "./LensArt";

const LENSES = [
  {
    key: "trace",
    Glyph: TraceGlyph,
    Art: TraceArt,
    title: "Trace",
    question: "What breaks if I change this file?",
    body: "Pick any file and see both directions at once: what it imports, and everything that imports it. The blast radius of a change, before you make it.",
    facts: ["Imports and dependents, coloured by direction", "Follows aliases, workspaces and re-exports", "Hover, click or tab through files"],
  },
  {
    key: "cycles",
    Glyph: CycleGlyph,
    Art: CycleArt,
    title: "Cycles",
    question: "Where is the code tangled?",
    body: "Circular imports hide until load order bites. RepoMind finds every cycle, draws it as a loop, and names the files on it so you know where to cut.",
    facts: ["Every strongly connected group, not just pairs", "Shown as a ring, never by colour alone", "Lists the exact files on each loop"],
  },
  {
    key: "hotspots",
    Glyph: HotspotGlyph,
    Art: HotspotArt,
    title: "Hotspots",
    question: "Which files does everything lean on?",
    body: "Rank files by how many others depend on them. These are the ones to read first, test hardest, and change with care.",
    facts: ["Ranked by real dependents", "Heat scales with fan-in", "Great first hour for new teammates"],
  },
];

const WASH: Record<string, string> = { trace: "blue", cycles: "red", hotspots: "amber" };

/** Three tinted panels that stick and stack as you scroll, one per lens. */
export function Lenses() {
  return (
    <section id="lenses" className="lx-section lx-lenses" data-wash="violet">
      <div className="lx-wrap">
        <SectionHead
          index="01"
          label="Lenses"
          title="One map,"
          accent="three questions."
          lede="The same graph, read three ways. Each lens answers something you would otherwise spend an afternoon grepping for."
        />
        <ol className="lx-lens-stack">
          {LENSES.map(({ key, Glyph, Art, title, question, body, facts }, n) => (
            <li key={key} className={`lx-lens-panel is-${key}`} style={{ "--n": n } as React.CSSProperties} data-glow data-wash={WASH[key]}>
              <div className="lx-lens-copy" data-reveal>
                <p className="lx-lens-top">
                  <span className="lx-lens-n">0{n + 1}</span>
                  <Glyph size={28} className="lx-lens-glyph" />
                  <span className="lx-lens-name">{title}</span>
                </p>
                <h3 className="lx-h3">{question}</h3>
                <p className="lx-lens-body">{body}</p>
                <ul className="lx-lens-facts">
                  {facts.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
              <div className="lx-lens-art" data-reveal="scale" style={{ "--d": 150 } as React.CSSProperties}>
                <Art />
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
