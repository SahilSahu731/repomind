"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Boxes,
  CircleDot,
  FileCode2,
  Flame,
  GitCompare,
  GitPullRequest,
  Github,
  Globe,
  Layers,
  Map as MapIcon,
  Package,
  Plus,
  RefreshCw,
  Route,
  Terminal,
  Waypoints,
} from "lucide-react";
import { siteConfig } from "@/config/site";
import { Counter, Eyebrow, Reveal, useInView } from "@/components/site/motion";
import { LensGraph, type LensKey } from "./graph";

function Wrap({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto max-w-[1240px] px-5 md:px-8 ${className}`}>{children}</div>;
}

const pill = "group inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-[14px] font-medium transition-all duration-300";
const btnLine = `${pill} border border-line-2 text-ink hover:border-ink`;

/* ───────────────────────── proof (stats) ───────────────────────── */

const BARS = [
  { t: "Imports resolved, vs. the reference resolver", v: 99.95, label: "99.95%" },
  { t: "Same map for the same commit, every run", v: 100, label: "100%" },
  { t: "Edges invented by a model", v: 0.6, label: "0%", none: true },
];

const STATS = [
  { n: 99.95, d: 2, suf: "%", t: "import agreement with the reference resolver" },
  { n: 1.8, d: 1, suf: "s", t: "to map sindresorhus/ky, clone to picture" },
  { n: 224348, d: 0, suf: "", t: "imports compared across 20 pinned repositories" },
  { n: 0, d: 0, suf: "", t: "AI guesses. Every edge is an import you can open" },
];

export function Proof() {
  const [ref, seen] = useInView<HTMLDivElement>(0.3);
  return (
    <section aria-labelledby="proof-title" className="bg-black py-28 md:py-36">
      <Wrap>
        <Reveal className="mx-auto max-w-[860px] text-center">
          <Eyebrow>Exact, not estimated</Eyebrow>
          <h2 id="proof-title" className="mt-5 text-[clamp(34px,4.4vw,58px)] leading-[1.06] font-medium tracking-[-0.04em] text-ink">
            Every arrow is an import <span className="text-gold-ink">you can open and read.</span>
          </h2>
        </Reveal>

        <div ref={ref} className="mt-16 grid gap-5 lg:grid-cols-[1.25fr_1fr]">
          <Reveal className="rounded-[28px] border border-line bg-mist p-7 md:p-10">
            <div className="flex items-baseline justify-between gap-4">
              <p className="text-[15px] font-medium text-ink">How the map is made</p>
              <p className="font-hm-mono text-[11px] tracking-[0.1em] text-dim uppercase">20-repo benchmark</p>
            </div>
            <div className="mt-8 grid gap-6">
              {BARS.map((b, i) => (
                <div key={b.t}>
                  <div className="mb-2 flex items-baseline justify-between text-[14px]">
                    <span className="text-ink-2">{b.t}</span>
                    <span className="font-hm-mono font-medium text-ink">{b.label}</span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-full bg-paper ring-1 ring-line">
                    <div
                      className={`h-full origin-left rounded-full transition-transform duration-[1400ms] ease-out-expo ${b.none ? "bg-line-2" : "bg-gradient-to-r from-gold to-gold-2"}`}
                      style={{ width: `${b.v}%`, transform: seen ? "scaleX(1)" : "scaleX(0)", transitionDelay: `${i * 160}ms` }}
                    />
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-8 text-[12.5px] leading-relaxed text-dim">
              Agreement is measured on a public 20-repository benchmark against the TypeScript compiler&rsquo;s own module resolution. The engine is pure: no network, no
              randomness, no model.
            </p>
          </Reveal>

          <div className="grid grid-cols-2 gap-5">
            {STATS.map((s, i) => (
              <Reveal key={s.t} delay={i * 90} className="flex flex-col justify-between rounded-[28px] border border-line p-5 transition-colors sm:p-6 hover:border-line-2 hover:bg-mist/60 md:p-7">
                <b className="block text-[clamp(26px,3.6vw,48px)] leading-none font-medium tracking-[-0.045em] text-ink">
                  <Counter to={s.n} decimals={s.d} suffix={s.suf} />
                </b>
                <p className="mt-6 text-[13.5px] leading-relaxed text-ink-2">{s.t}</p>
              </Reveal>
            ))}
          </div>
        </div>

        <div className="mt-12 flex justify-center">
          <Link href="/-/docs/accuracy-and-limits" className={btnLine}>
            Read the benchmark <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </Link>
        </div>
      </Wrap>
    </section>
  );
}

/* ───────────────────────── lenses: pastel frames ───────────────────────── */

const LENSES: { key: LensKey; name: string; I: typeof MapIcon; title: string; body: string; bg: string; doc: string }[] = [
  {
    key: "trace",
    name: "Trace",
    I: Route,
    title: "What breaks if I change this?",
    body: "Pick a file and see both directions: what it imports, and everything that imports it.",
    bg: "bg-[linear-gradient(140deg,#dfe8f7_0%,#c9d8f1_55%,#e9eefa_100%)]",
    doc: "/-/docs/reading-the-map",
  },
  {
    key: "cycles",
    name: "Cycles",
    I: RefreshCw,
    title: "Where is the code tangled?",
    body: "Every circular import, drawn as a loop, with the files on it named so you know where to cut.",
    bg: "bg-[linear-gradient(140deg,#f8ecd0_0%,#f1dca9_55%,#faf1dc_100%)]",
    doc: "/-/docs/reading-the-map",
  },
  {
    key: "hotspots",
    name: "Hotspots",
    I: Flame,
    title: "What does everything lean on?",
    body: "Files ranked by how many others depend on them. Read these first, change them with care.",
    bg: "bg-[linear-gradient(140deg,#e4e8d2_0%,#d2d9b4_55%,#eef0e1_100%)]",
    doc: "/-/docs/reading-the-map",
  },
  {
    key: "paths",
    name: "Paths",
    I: Waypoints,
    title: "How does this reach that?",
    body: "Pick two files and see the chain of imports between them. ⌘K jumps to any file.",
    bg: "bg-[linear-gradient(140deg,#f7e0d5_0%,#efc8b5_55%,#fbece4_100%)]",
    doc: "/-/docs/reading-the-map",
  },
];

export function Lenses() {
  return (
    <section id="lenses" aria-labelledby="lenses-title" className="scroll-mt-16 border-t border-line bg-black py-28 md:py-36">
      <Wrap>
        <div className="grid items-end gap-8 md:grid-cols-[1.4fr_1fr] md:gap-16">
          <Reveal>
            <Eyebrow>For people reading code</Eyebrow>
            <h2 id="lenses-title" className="mt-5 text-[clamp(34px,4.4vw,58px)] leading-[1.06] font-medium tracking-[-0.04em] text-ink">
              The same graph, drawn as a map you can explore.
            </h2>
          </Reveal>
          <Reveal delay={120}>
            <p className="max-w-[400px] text-[16px] leading-relaxed text-ink-2">
              Open any public repository in the browser and read it four ways. Each lens answers a question you&rsquo;d otherwise answer with an afternoon of grep.
            </p>
          </Reveal>
        </div>

        <div className="mt-16 grid gap-5 md:grid-cols-2">
          {LENSES.map((l, i) => (
            <Reveal key={l.key} delay={(i % 2) * 120}>
              <article className="group">
                <div className={`relative overflow-hidden rounded-[28px] p-5 transition-transform duration-700 ease-out-expo group-hover:-translate-y-1 md:p-8 ${l.bg}`}>
                  <div className="overflow-hidden rounded-[18px] bg-paper shadow-[0_30px_60px_-30px_rgba(0,0,0,.8)] ring-1 ring-line transition-transform duration-700 ease-out-expo group-hover:scale-[1.015]">
                    <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
                      <l.I className="size-3.5 text-gold-ink" aria-hidden />
                      <span className="text-[12px] font-medium text-ink">{l.name}</span>
                      <span className="font-hm-mono ml-auto text-[10.5px] text-dim">example project</span>
                    </div>
                    <div className="px-2 py-1">
                      <LensGraph lens={l.key} theme="dark" id={`lens-${l.key}`} />
                    </div>
                  </div>
                </div>
                <div className="mt-6 flex items-start justify-between gap-6 px-1">
                  <div>
                    <h3 className="text-[20px] font-medium tracking-[-0.02em] text-ink">{l.title}</h3>
                    <p className="mt-2 max-w-[420px] text-[14.5px] leading-relaxed text-ink-2">{l.body}</p>
                  </div>
                  <Link
                    href={l.doc}
                    aria-label={`Explore the ${l.name} lens`}
                    className="mt-1 inline-flex flex-none items-center gap-1 text-[14px] font-medium text-ink underline-offset-4 hover:underline"
                  >
                    Explore <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </Link>
                </div>
              </article>
            </Reveal>
          ))}
        </div>
      </Wrap>
    </section>
  );
}

/* ───────────────────────── interactive demo (dark) ───────────────────────── */

const DEMO: { key: LensKey; name: string; q: string; legend: [string, string][] }[] = [
  { key: "map", name: "Map", q: "The whole repo at a glance: folders first, then files, imports flowing between them.", legend: [["#ffffff", "import"]] },
  { key: "trace", name: "Trace", q: "lib/session.ts: what it imports, and every file that imports it.", legend: [["#7aa8f0", "imported by"], ["#e2b65c", "imports"]] },
  { key: "cycles", name: "Cycles", q: "Two loops found. Each is drawn as a ring so it never relies on colour alone.", legend: [["#f07070", "on a cycle"]] },
  { key: "hotspots", name: "Hotspots", q: "lib/utils.ts has the most dependents. Read it first, test it hardest.", legend: [["#e8926f", "dependents"]] },
  { key: "paths", name: "Paths", q: "app/page.tsx reaches lib/utils.ts in three hops.", legend: [["#e8926f", "shortest import chain"]] },
];
const CYCLE_MS = 5200;

export function Demo() {
  const [i, setI] = useState(0);
  const [auto, setAuto] = useState(true);
  const [ref, seen] = useInView<HTMLDivElement>(0.3);
  useEffect(() => {
    if (!auto || !seen) return;
    const id = window.setTimeout(() => setI((v) => (v + 1) % DEMO.length), CYCLE_MS);
    return () => window.clearTimeout(id);
  }, [i, auto, seen]);
  const d = DEMO[i]!;
  return (
    <section aria-labelledby="demo-title" className="bg-black pb-28 md:pb-36">
      <Wrap>
        <div ref={ref} className="relative overflow-hidden rounded-[32px] bg-black text-white">
          <div className="hm-dots pointer-events-none absolute inset-0 opacity-70" aria-hidden />
          <div className="relative grid gap-10 p-6 md:p-12 lg:grid-cols-[360px_1fr] lg:gap-12">
            <div className="flex flex-col">
              <Eyebrow dark>Try it here</Eyebrow>
              <h2 id="demo-title" className="mt-5 text-[clamp(30px,3.4vw,44px)] leading-[1.08] font-medium tracking-[-0.035em]">
                One graph. Switch the question.
              </h2>
              <div role="tablist" aria-label="Lenses" className="mt-8 grid gap-1.5">
                {DEMO.map((x, n) => (
                  <button
                    key={x.key}
                    role="tab"
                    type="button"
                    aria-selected={n === i}
                    aria-controls="demo-panel"
                    onClick={() => {
                      setI(n);
                      setAuto(false);
                    }}
                    className={`relative overflow-hidden rounded-2xl px-4 py-3 text-left text-[15px] transition-colors duration-300 ${n === i ? "bg-white/[.08] text-white" : "text-white/55 hover:bg-white/[.04] hover:text-white"}`}
                  >
                    <span className="font-hm-mono mr-3 text-[11px] text-white/35">0{n + 1}</span>
                    {x.name}
                    {n === i && auto && (
                      <span
                        key={`bar-${i}`}
                        className="absolute bottom-0 left-0 h-[2px] w-full origin-left bg-gold-2"
                        style={{ animation: `hm-bar ${CYCLE_MS}ms linear both` }}
                        aria-hidden
                      />
                    )}
                  </button>
                ))}
              </div>
              <p key={d.key} className="animate-hm-in mt-8 text-[15px] leading-relaxed text-white/70" aria-live="polite">
                {d.q}
              </p>
              <ul className="mt-5 flex flex-wrap gap-4 text-[12.5px] text-white/60">
                {d.legend.map(([c, t]) => (
                  <li key={t} className="inline-flex items-center gap-2">
                    <i className="h-[3px] w-5 rounded-full" style={{ background: c }} aria-hidden />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
            <div id="demo-panel" role="tabpanel" aria-label={`${d.name} lens`} className="self-center rounded-[22px] bg-white/[.03] p-2 ring-1 ring-white/[.08] md:p-4">
              <LensGraph lens={d.key} theme="dark" id="demo" />
            </div>
          </div>
        </div>
      </Wrap>
    </section>
  );
}

/* ───────────────────────── open source band ───────────────────────── */

export function OpenSource() {
  return (
    <section aria-labelledby="oss-title" className="relative overflow-hidden bg-plum text-white">
      <div className="hm-dots pointer-events-none absolute inset-0" aria-hidden />
      <div className="pointer-events-none absolute -top-40 left-1/3 size-[560px] rounded-full bg-[radial-gradient(closest-side,rgba(217,119,87,.18),transparent)]" aria-hidden />
      <Wrap className="relative grid items-center gap-14 py-28 md:py-32 lg:grid-cols-2">
        <Reveal className="min-w-0">
          <Eyebrow dark>Open source</Eyebrow>
          <h2 id="oss-title" className="mt-5 text-[clamp(38px,5vw,64px)] leading-[1.02] font-medium tracking-[-0.045em]">
            Built in the open.
            <br />
            <span className="text-white/45">Read every line.</span>
          </h2>
          <p className="mt-6 max-w-[460px] text-[16px] leading-relaxed text-white/70">
            The parser, the resolver, the health checks and the MCP server are open source. If an answer looks wrong, you can see exactly why, file an issue, or fix it
            yourself.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <a href={siteConfig.links.github} target="_blank" rel="noreferrer" className={`${pill} bg-cream text-coal hover:shadow-[0_0_0_4px_rgba(255,255,255,.14)]`}>
              <Github className="size-4" aria-hidden /> View on GitHub
            </a>
            <Link href="/-/docs/getting-started" className={`${pill} border border-white/25 text-white hover:border-white/60`}>
              Read the docs <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          </div>
        </Reveal>
        <Reveal delay={140} className="min-w-0">
          <div className="overflow-hidden rounded-[22px] bg-black/55 shadow-[0_40px_90px_-30px_rgba(0,0,0,.8)] ring-1 ring-white/10 backdrop-blur">
            <div className="flex items-center gap-1.5 border-b border-white/[.08] px-5 py-3">
              <i className="size-2.5 rounded-full bg-white/15" />
              <i className="size-2.5 rounded-full bg-white/15" />
              <i className="size-2.5 rounded-full bg-white/15" />
              <span className="font-hm-mono ml-3 text-[11px] text-white/40">~/repomind</span>
            </div>
            <pre tabIndex={0} aria-label="Example commands" className="font-hm-mono overflow-x-auto px-5 py-5 text-[13px] leading-[1.9]">
              <code>
                <span className="text-white/40">$ </span>
                <span className="text-white">npx repomind overview --budget 800</span>
                {"\n"}
                <span className="text-white/45">  # shop · 1,284 files · 6 areas in 3 layers</span>
                {"\n"}
                <span className="text-white/40">$ </span>
                <span className="text-white">npx repomind check --base main</span>
                {"\n"}
                <span className="text-emerald-300">  ✓ No new problems introduced since main.</span>
                {"\n\n"}
                <span className="text-white/40"># or use the engine directly; it is pure and deterministic</span>
                {"\n"}
                <span className="text-gold-2">import</span> <span className="text-white">{"{ analyze, healthFlags }"}</span> <span className="text-gold-2">from</span>{" "}
                <span className="text-[#a8c4f0]">&quot;@repomind/core&quot;</span>
                {"\n"}
                <span className="text-white/45">{"// same commit in, same graph out"}</span>
                <span className="animate-hm-blink ml-1 inline-block h-3.5 w-[7px] translate-y-0.5 bg-white/80" aria-hidden />
              </code>
            </pre>
          </div>
        </Reveal>
      </Wrap>
    </section>
  );
}

/* ───────────────────────── everywhere you work ───────────────────────── */

const SURFACES = [
  { I: Globe, n: "Web", d: "Change github.com to the RepoMind host in any public repo link.", how: "", status: "live", href: "/#search" },
  { I: Bot, n: "MCP server", d: "Your coding agent asks the graph before it edits and checks its work after.", how: "npx repomind mcp", status: "new", href: "/-/docs/coding-agents" },
  { I: Terminal, n: "CLI", d: "Open the map of any folder, diff two branches, export a diagram. All on your machine.", how: "npx repomind", status: "new", href: "/-/docs/cli" },
  { I: GitPullRequest, n: "CI check", d: "Fail the build when a branch adds cycles or broken imports; annotate the line.", how: "uses: …/repomind/action", status: "new", href: "/-/docs/cli#in-github-actions" },
  { I: GitCompare, n: "Compare", d: "What a pull request or a release did to the structure, and the problems it added.", how: "…/owner/repo/pull/123", status: "new", href: "/-/docs/compare" },
  { I: MapIcon, n: "README embeds", d: "A diagram that redraws itself when your default branch changes.", how: "![map](…/embed.svg)", status: "new", href: "/-/docs/embeds" },
] as const;

export function Everywhere({ host }: { host: string }) {
  return (
    <section aria-labelledby="where-title" className="bg-mist py-28 md:py-36">
      <Wrap>
        <div className="grid items-end gap-8 md:grid-cols-[1.4fr_1fr] md:gap-16">
          <Reveal>
            <Eyebrow>Everywhere you work</Eyebrow>
            <h2 id="where-title" className="mt-5 text-[clamp(34px,4.4vw,58px)] leading-[1.06] font-medium tracking-[-0.04em] text-ink">
              Start in the browser. Take the map with you.
            </h2>
          </Reveal>
          <Reveal delay={120}>
            <p className="max-w-[400px] text-[16px] leading-relaxed text-ink-2">One engine, wherever code gets read or written: by you in the browser, by your agent in the editor, by CI on every branch.</p>
          </Reveal>
        </div>
        <Reveal className="mt-14">
          <div className="overflow-hidden rounded-[28px] border border-line bg-paper shadow-[0_30px_80px_-50px_rgba(0,0,0,.8)]">
            <div className="font-hm-mono hidden grid-cols-[1.1fr_2fr_1.3fr_130px] gap-6 border-b border-line px-8 py-4 text-[11px] tracking-[0.12em] text-dim uppercase md:grid">
              <span>Surface</span>
              <span>What it does</span>
              <span>How</span>
              <span className="text-right">Status</span>
            </div>
            <ul>
              {SURFACES.map((s, i) => (
                <li
                  key={s.n}
                  className={`grid gap-2 px-6 py-5 transition-colors hover:bg-mist/70 md:grid-cols-[1.1fr_2fr_1.3fr_130px] md:items-center md:gap-6 md:px-8 ${i ? "border-t border-line" : ""}`}
                >
                  <span className="flex items-center gap-3 text-[15.5px] font-medium text-ink">
                    <span className="grid size-9 place-items-center rounded-xl bg-mist ring-1 ring-line">
                      <s.I className="size-4 text-ink" aria-hidden />
                    </span>
                    {s.n}
                  </span>
                  <span className="text-[14px] leading-relaxed text-ink-2">{s.d}</span>
                  <code className="font-hm-mono w-fit truncate rounded-lg bg-mist px-2.5 py-1 text-[12px] text-ink-2 ring-1 ring-line">
                    {s.status === "live" ? `${host}/owner/repo` : s.how}
                  </code>
                  <span className="md:text-right">
                    {s.status === "live" ? (
                      <Link href={s.href} aria-label={`${s.n}: available`} className="inline-flex items-center gap-1.5 rounded-full bg-plum px-3.5 py-1.5 text-[12.5px] font-medium text-white hover:bg-plum-2">
                        <i className="size-1.5 rounded-full bg-emerald-400" aria-hidden /> Available
                      </Link>
                    ) : (
                      <Link href={s.href} aria-label={`${s.n}: new, read the docs`} className="inline-flex items-center gap-1.5 rounded-full border border-gold/40 px-3.5 py-1.5 text-[12.5px] font-medium text-gold-2 hover:border-gold">
                        <i className="size-1.5 rounded-full bg-gold-2" aria-hidden /> New
                      </Link>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Reveal>
      </Wrap>
    </section>
  );
}

/* ───────────────────────── what it parses (carousel) ───────────────────────── */

const PARSED = [
  { I: FileCode2, n: "Relative imports", d: "import, require() and literal dynamic import(), with the extension and index rules your tools use.", code: "./cart → ./cart/index.ts" },
  { I: Waypoints, n: "Path aliases", d: "tsconfig and jsconfig paths, baseUrl and extends, followed all the way down.", code: "@/lib/utils → src/lib/utils.ts" },
  { I: Boxes, n: "Workspaces", d: "npm, yarn and pnpm workspaces and package exports, so a monorepo maps as one graph.", code: "@acme/ui → packages/ui/src" },
  { I: Layers, n: "Re-exports and types", d: "Barrel files, export * from, and type-only imports, each kept apart.", code: "export * from './button'" },
  { I: Package, n: "Packages and built-ins", d: "npm packages and Node built-ins are recognised as such, never confused with your files.", code: "zod · node:fs" },
  { I: CircleDot, n: "Entry points", d: "Next.js, Vite, React Router, Astro, Expo, Node and libraries: where your code starts.", code: "app/page.tsx · src/main.ts" },
];

export function Parsed() {
  const [i, setI] = useState(0);
  const go = (d: number) => setI((v) => (v + d + PARSED.length) % PARSED.length);
  return (
    <section aria-labelledby="parsed-title" aria-roledescription="carousel" className="overflow-hidden bg-black py-28 md:py-36">
      <Wrap>
        <div className="flex flex-wrap items-end justify-between gap-8">
          <Reveal>
            <Eyebrow>What the engine understands</Eyebrow>
            <h2 id="parsed-title" className="mt-5 max-w-[640px] text-[clamp(34px,4.4vw,58px)] leading-[1.06] font-medium tracking-[-0.04em] text-ink">
              Resolved the way your bundler does.
            </h2>
          </Reveal>
          <div className="flex gap-2">
            <button type="button" onClick={() => go(-1)} aria-label="Previous" className="grid size-12 place-items-center rounded-full border border-line-2 text-ink transition-colors hover:border-ink">
              <ArrowLeft className="size-4" aria-hidden />
            </button>
            <button type="button" onClick={() => go(1)} aria-label="Next" className="grid size-12 place-items-center rounded-full bg-plum text-white transition-colors hover:bg-plum-2">
              <ArrowRight className="size-4" aria-hidden />
            </button>
          </div>
        </div>
      </Wrap>
      <div className="mx-auto mt-14 max-w-[1240px] px-5 md:px-8">
        <div className="flex gap-5 transition-transform duration-700 ease-out-expo" style={{ transform: `translateX(calc(${-i} * (min(420px, 82vw) + 20px)))` }}>
          {PARSED.map((p, n) => (
            <article
              key={p.n}
              aria-roledescription="slide"
              aria-label={`${n + 1} of ${PARSED.length}: ${p.n}`}
              aria-hidden={n < i || undefined}
              className={`flex w-[min(420px,82vw)] flex-none flex-col rounded-[28px] border p-8 transition-all duration-700 ${n === i ? "border-ink/15 bg-mist" : "border-line bg-paper"} ${n < i ? "opacity-0" : ""}`}
            >
              <span className="grid size-11 place-items-center rounded-2xl bg-black ring-1 ring-line">
                <p.I className="size-5 text-gold-ink" aria-hidden />
              </span>
              <h3 className="mt-10 text-[22px] font-medium tracking-[-0.02em] text-ink">{p.n}</h3>
              <p className="mt-3 flex-1 text-[15px] leading-relaxed text-ink-2">{p.d}</p>
              <code className="font-hm-mono mt-8 block truncate rounded-xl bg-black px-4 py-3 text-[12.5px] text-gold-2 ring-1 ring-line">{p.code}</code>
            </article>
          ))}
        </div>
        <div className="mt-10 flex justify-center gap-2" aria-hidden>
          {PARSED.map((p, n) => (
            <button key={p.n} type="button" tabIndex={-1} onClick={() => setI(n)} className={`h-1.5 rounded-full transition-all duration-500 ${n === i ? "w-8 bg-ink" : "w-1.5 bg-line-2 hover:bg-dim"}`} />
          ))}
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── FAQ ───────────────────────── */

const FAQ: { q: string; a: ReactNode }[] = [
  {
    q: "Which agents does it work with?",
    a: (
      <>
        Any MCP client: Claude Code, Cursor, VS Code, Windsurf and others. For Claude Code, run{" "}
        <code className="font-hm-mono text-ink">claude mcp add repomind -- npx -y repomind mcp</code> in your repository.
      </>
    ),
  },
  { q: "Is any of this generated by AI?", a: "No. Every answer comes from import statements the parser found and resolved. The same code always gives the same graph and the same flags." },
  {
    q: "Does my code leave my machine?",
    a: "Not with the CLI or MCP server: they run locally and keep sessions in .repomind/ inside your repository. On the website, public repositories are downloaded to a temporary folder, analyzed and deleted; only the map is kept.",
  },
  {
    q: "Will it flag the problems we already have?",
    a: "No. Health checks compare against where the agent session or branch started, so only what the change introduced is flagged. Thresholds come from your own repository's sizes.",
  },
  { q: "Which languages does it map?", a: "JavaScript and TypeScript, including tsconfig path aliases, workspace packages and re-exports. Python is planned." },
  { q: "What does it cost?", a: "The CLI, the MCP server and mapping public repositories are free and open source." },
  {
    q: "Why is an import missing?",
    a: (
      <>
        Usually a bundler alias the engine can&rsquo;t see. You can declare it in <code className="font-hm-mono text-ink">.repomind.yml</code>. See{" "}
        <Link href="/-/docs/accuracy-and-limits" className="text-ink underline underline-offset-4">
          Accuracy and limits
        </Link>
        .
      </>
    ),
  },
];

export function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section aria-labelledby="faq-title" className="border-t border-line bg-black py-28 md:py-36">
      <Wrap className="grid gap-12 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
        <Reveal>
          <Eyebrow>FAQ</Eyebrow>
          <h2 id="faq-title" className="mt-5 text-[clamp(34px,4.4vw,58px)] leading-[1.06] font-medium tracking-[-0.04em] text-ink">
            Questions, answered.
          </h2>
          <p className="mt-6 max-w-[340px] text-[15.5px] leading-relaxed text-ink-2">
            Something else?{" "}
            <a href={`${siteConfig.links.github}/issues`} target="_blank" rel="noreferrer" className="text-ink underline underline-offset-4">
              Open an issue
            </a>{" "}
            or read the{" "}
            <Link href="/-/docs/faq" className="text-ink underline underline-offset-4">
              full FAQ
            </Link>
            .
          </p>
        </Reveal>
        <ul className="border-t border-line">
          {FAQ.map((f, n) => {
            const on = open === n;
            return (
              <li key={f.q} className="border-b border-line">
                <h3>
                  <button
                    type="button"
                    aria-expanded={on}
                    aria-controls={`faq-${n}`}
                    onClick={() => setOpen(on ? null : n)}
                    className="flex w-full items-center justify-between gap-6 py-6 text-left text-[18px] font-medium tracking-[-0.015em] text-ink"
                  >
                    {f.q}
                    <span className={`grid size-9 flex-none place-items-center rounded-full border transition-all duration-500 ${on ? "rotate-45 border-plum bg-plum text-white" : "border-line-2 text-ink"}`}>
                      <Plus className="size-4" aria-hidden />
                    </span>
                  </button>
                </h3>
                <div id={`faq-${n}`} inert={!on} className={`grid transition-[grid-template-rows] duration-500 ease-out-expo ${on ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
                  <div className="overflow-hidden">
                    <p className="max-w-[560px] pb-6 text-[15.5px] leading-relaxed text-ink-2">{f.a}</p>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </Wrap>
    </section>
  );
}
