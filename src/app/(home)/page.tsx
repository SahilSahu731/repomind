import Link from "next/link";
import { ArrowRight, ArrowUpRight, Plus } from "lucide-react";
import { LandingHero } from "@/components/landing/LandingHero";
import { RepoAnalyzeBar } from "@/components/landing/RepoAnalyzeBar";
import { Reveal } from "@/components/landing/Reveal";
import { StructuredData } from "@/components/StructuredData";
import { landingFaqs } from "@/components/landing/content";

const capabilities = [
  {
    title: "See the architecture",
    body: "Layers, modules, and responsibilities — the shape behind the file tree, explained in plain language.",
  },
  {
    title: "Trace the dependencies",
    body: "Select any file to see what it imports and what depends on it, before you touch it.",
  },
  {
    title: "Find your starting point",
    body: "An ordered reading path through the code, so onboarding starts with intent rather than guesswork.",
  },
];

const reportSections = [
  ["Architecture overview", "How the system is layered and why."],
  ["Detected stack", "Languages, frameworks, and key libraries."],
  ["Entry points", "Where requests and jobs begin."],
  ["Dependency map", "Interactive graph of imports and dependents."],
  ["Structural concerns", "Cycles, hotspots, and oversized modules."],
  ["Reading path", "A guided, ordered tour for new contributors."],
];

const stack = ["TypeScript", "Python", "Go", "Rust", "Java", "Next.js", "Django", "Rails", "Node.js", "Kotlin", "PostgreSQL", "React"];

const steps = [
  ["Sign in with GitHub", "One click. RepoMind only reads what you explicitly choose to share."],
  ["Paste a repository", "Any public repository URL, or a private one you've granted access to."],
  ["Explore the report", "Navigate the map, inspect files, and follow your reading path."],
];

export default function HomePage() {
  return (
    <div className="editorial-home am-home">
      <StructuredData />
      <LandingHero />

      <div className="am-marquee" aria-hidden="true">
        <div className="am-marquee-track">
          {[...stack, ...stack].map((item, i) => (
            <span key={`${item}-${i}`}>{item}</span>
          ))}
        </div>
      </div>

      <section id="product" className="am-container am-section am-split">
        <Reveal><p className="am-eyebrow">What RepoMind does</p></Reveal>
        <div className="am-capabilities">
          {capabilities.map((item, i) => (
            <Reveal as="article" key={item.title} delay={i * 120}>
              <span className="am-cap-num">0{i + 1}</span>
              <h2 className="am-h3">{item.title}</h2>
              <p>{item.body}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <section id="report" className="am-band">
        <div className="am-container am-section">
          <Reveal className="am-section-head">
            <h2 className="am-h2">One report. The whole picture.</h2>
            <p>
              Every analysis produces a saved, shareable report in your private
              workspace — structured for the questions you actually ask on day one.
            </p>
          </Reveal>
          <div className="am-report-grid">
            {reportSections.map(([title, body], i) => (
              <Reveal as="article" className="am-card" key={title} delay={(i % 3) * 100}>
                <span className="am-card-index">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="am-h3">{title}</h3>
                <p>{body}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section id="workflow" className="am-container am-section am-split">
        <Reveal><h2 className="am-h2">From curious to confident.</h2></Reveal>
        <ol className="am-steps">
          {steps.map(([title, body], i) => (
            <Reveal as="li" key={title} delay={i * 120}>
              <span className="am-step-num">0{i + 1}</span>
              <div>
                <h3 className="am-h4">{title}</h3>
                <p>{body}</p>
              </div>
            </Reveal>
          ))}
        </ol>
      </section>

      <section id="faq" className="am-container am-section am-split">
        <Reveal>
          <h2 className="am-h2">Questions</h2>
          <Link href="/support" className="am-link">
            More on support <ArrowUpRight size={16} />
          </Link>
        </Reveal>
        <Reveal className="am-faq">
          {landingFaqs.map(([question, answer]) => (
            <details key={question}>
              <summary>
                <span>{question}</span>
                <Plus size={20} />
              </summary>
              <p>{answer}</p>
            </details>
          ))}
        </Reveal>
      </section>

      <section id="analyze" className="am-cta">
        <div className="am-container am-section am-split">
          <Reveal>
            <h2 className="am-h2">Your repository, made legible.</h2>
            <p className="am-lede">
              Paste a GitHub URL to begin. Analysis is read-only and your
              reports stay in your private workspace.
            </p>
            <Link href="/login" className="am-link">
              Sign in with GitHub <ArrowRight size={16} />
            </Link>
          </Reveal>
          <Reveal delay={150}>
            <RepoAnalyzeBar variant="editorial" />
          </Reveal>
        </div>
      </section>
    </div>
  );
}
