import type { Metadata } from "next";
import { StructuredData } from "@/components/StructuredData";
import { Hero } from "./_components/hero/Hero";
import { RepoMarquee } from "./_components/sections/RepoMarquee";
import { Stats } from "./_components/sections/Stats";
import { Lenses } from "./_components/sections/Lenses";
import { CompareSlider } from "./_components/sections/CompareSlider";
import { Pipeline } from "./_components/sections/Pipeline";
import { ExportPlayground } from "./_components/sections/ExportPlayground";
import { Spotlight } from "./_components/motion/Spotlight";
import { SectionHead } from "./_components/ui/SectionHead";
import { Accordion } from "./_components/ui/Accordion";

export const metadata: Metadata = { alternates: { canonical: "/" } };

const FAQ: [string, string][] = [
  ["Which languages?", "JavaScript and TypeScript today, including path aliases, workspace packages and re-exports. More languages come later."],
  ["Is my code stored?", "No. Repositories are cloned into a temporary folder, analysed, and deleted. Only the map is kept."],
  ["Private repositories?", "Planned through the RepoMind GitHub App. You choose which repositories it can see, and their maps stay private to you."],
  ["What does it cost?", "Public repositories will be free. RepoMind is being rebuilt in the open, so follow along on GitHub."],
  ["Is any of this AI-generated?", "No. Every edge on the map is an import statement the parser found and resolved. Same input, same map, every time."],
];

export default function HomePage() {
  return (
    <>
      <StructuredData />
      <Hero />
      <RepoMarquee />
      <Stats />
      <Lenses />

      <section className="lx-section lx-compare-sec" data-wash="coral">
        <div className="lx-wrap">
          <SectionHead
            index="02"
            label="Before & after"
            title="Thirteen imports in your head,"
            accent="or one picture?"
            lede="Drag the handle. Same app, same imports. One side is what you read today; the other is what RepoMind draws."
          />
          <CompareSlider />
        </div>
      </section>

      <Spotlight id="pipeline" className="lx-section lx-night" data-wash="blue">
        <div className="lx-wrap">
          <SectionHead
            index="03"
            label="Pipeline"
            title="From URL to map"
            accent="in seconds."
            lede="Five stages, all real code. Watch the worker run, or click any stage to replay it."
          />
          <Pipeline />
        </div>
      </Spotlight>

      <section id="export" className="lx-section" data-wash="violet">
        <div className="lx-wrap">
          <SectionHead
            index="04"
            label="Export"
            title="Take the map"
            accent="anywhere."
            lede="READMEs, docs, slides, CI. Pick a format and copy it straight into your project."
          />
          <ExportPlayground />
        </div>
      </section>

      <section className="lx-section lx-rule lx-faq" data-wash="coral">
        <div className="lx-wrap lx-faq-grid">
          <SectionHead index="05" label="Questions" title="Good" accent="questions." />
          <Accordion items={FAQ} />
        </div>
      </section>
    </>
  );
}
