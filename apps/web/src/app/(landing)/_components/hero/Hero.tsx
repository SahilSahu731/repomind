import { siteConfig } from "@/config/site";
import { ArrowGlyph } from "../icons/Glyphs";
import { RotatingWord } from "../motion/RotatingWord";
import { TiltStage } from "../motion/TiltStage";
import { MapDemo } from "../demo/MapDemo";
import { HeroChips } from "./HeroChips";
import { HeroGraph } from "./HeroGraph";
import { HeroMesh } from "./HeroMesh";
import { RepoSearch } from "./RepoSearch";

const delay = (ms: number) => ({ "--d": ms }) as React.CSSProperties;

/** Centred headline over a live graph, the repo lookup, then the product laid out in 3D. */
export function Hero() {
  const host = new URL(siteConfig.url).host;
  return (
    <section className="lx-hero" data-wash="blue">
      <div className="lx-hero-bg" aria-hidden="true">
        <HeroMesh />
        <div className="lx-hero-dots" />
        <HeroGraph />
      </div>
      <HeroChips />

      <div className="lx-wrap lx-hero-head">
        <a href={siteConfig.links.github} target="_blank" rel="noreferrer" className="lx-hero-note lx-enter">
          <span className="lx-live" aria-hidden="true" />
          <span className="lx-hero-note-long">Being rebuilt in the open</span>
          <span className="lx-hero-note-sep" aria-hidden="true" />
          <u>Follow on GitHub</u>
          <ArrowGlyph size={14} />
        </a>

        <h1 className="lx-display lx-hero-title">
          <span className="lx-enter" style={delay(90)}>
            Understand any
          </span>{" "}
          <span className="lx-enter lx-hero-cycle" style={delay(180)}>
            <RotatingWord words={["codebase.", "monorepo.", "library.", "pull request."]} />
          </span>
        </h1>

        <p className="lx-lede lx-hero-lede lx-enter" style={delay(280)}>
          Swap <code>github.com</code> for <code>{host}</code> and get a living map of how every file depends on the others. Built from
          the real imports, never guessed.
        </p>

        <div className="lx-enter lx-hero-search" style={delay(380)}>
          <RepoSearch host={host} />
        </div>
      </div>

      <div id="demo" className="lx-hero-stage">
        <TiltStage>
          <MapDemo />
        </TiltStage>
      </div>
    </section>
  );
}
