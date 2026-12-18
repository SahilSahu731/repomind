"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  CircleAlert,
  Compass,
  Copy,
  CopyCheck,
  FileSearch,
  GitBranch,
  GitPullRequest,
  Github,
  Layers,
  ListTree,
  Radio,
  Route,
  ScanSearch,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  Unlink,
  Waypoints,
  X,
} from "lucide-react";
import { siteConfig } from "@/config/site";
import { Eyebrow, Reveal, useInView } from "@/components/site/motion";
import { FEATURED } from "./data";
import { RepoSearch } from "./search";

export const MCP_ADD = "claude mcp add repomind -- npx -y repomind mcp";

function Wrap({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto max-w-[1240px] px-5 md:px-8 ${className}`}>{children}</div>;
}

const pill = "group inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-[14px] font-medium transition-all duration-300";

/** A one-line command with a copy button. */
export function CopyCommand({ command, className = "" }: { command: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(id);
  }, [copied]);
  return (
    <div className={`flex min-w-0 items-center gap-3 rounded-full bg-white/[.04] py-1.5 pr-1.5 pl-4 ring-1 ring-white/10 ${className}`}>
      <span className="font-hm-mono flex-none text-[12.5px] text-gold-2" aria-hidden>
        $
      </span>
      <code className="font-hm-mono min-w-0 flex-1 truncate text-[12.5px] text-white/85">{command}</code>
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(command).then(() => setCopied(true));
        }}
        aria-label={copied ? "Copied" : "Copy command"}
        className="grid size-8 flex-none place-items-center rounded-full bg-white/[.06] text-white/70 transition-colors hover:bg-white/15 hover:text-white"
      >
        {copied ? <Check className="size-3.5 text-emerald-400" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </div>
  );
}

/* ───────────────────────── hero: an agent session, replayed ───────────────────────── */

type Step =
  | { k: "user"; t: string }
  | { k: "tool"; t: string; out: string }
  | { k: "edit"; t: string }
  | { k: "flag"; t: string; fix: string }
  | { k: "ok"; t: string };

/** One agent session, step by step; `g` is the graph state to draw at that step. */
const SESSION: { s: Step; g: "base" | "edit" | "cycle" | "fixed" }[] = [
  { s: { k: "user", t: "Add currency conversion to checkout" }, g: "base" },
  { s: { k: "tool", t: "repomind_check_change lib/money.ts", out: "14 files depend on it · 3 entry points" }, g: "base" },
  { s: { k: "edit", t: "add lib/fx.ts" }, g: "edit" },
  { s: { k: "edit", t: "edit lib/money.ts" }, g: "cycle" },
  { s: { k: "tool", t: "repomind_session_report", out: "1 problem to fix" }, g: "cycle" },
  {
    s: { k: "flag", t: "New import cycle: lib/fx.ts → checkout/flow.ts → lib/money.ts", fix: "Pass the rate in instead of importing checkout." },
    g: "cycle",
  },
  { s: { k: "edit", t: "edit lib/fx.ts" }, g: "fixed" },
  { s: { k: "ok", t: "No problems · +1 file · +2 imports" }, g: "fixed" },
];

const NODES = {
  app: { x: 60, y: 40, l: "app/page" },
  flow: { x: 200, y: 40, l: "checkout/flow" },
  auth: { x: 60, y: 130, l: "auth/session" },
  money: { x: 200, y: 130, l: "lib/money" },
  fx: { x: 330, y: 85, l: "lib/fx" },
} as const;
type N = keyof typeof NODES;

function SessionGraph({ g }: { g: (typeof SESSION)[number]["g"] }) {
  const edges: { a: N; b: N; state?: "new" | "bad" }[] = [
    { a: "app", b: "flow" },
    { a: "app", b: "auth" },
    { a: "flow", b: "money" },
    { a: "auth", b: "money" },
  ];
  if (g !== "base") edges.push({ a: "money", b: "fx", state: "new" });
  if (g === "cycle") edges.push({ a: "fx", b: "flow", state: "bad" });
  const onCycle = (n: N) => g === "cycle" && (n === "fx" || n === "flow" || n === "money");
  const W = 96;
  const H = 30;
  return (
    <svg viewBox="0 0 400 170" className="h-auto w-full" role="img" aria-label="Import graph of the example change">
      <defs>
        <marker id="hero-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 8 4 0 8z" fill="currentColor" />
        </marker>
      </defs>
      {edges.map((e) => {
        const a = NODES[e.a];
        const b = NODES[e.b];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy);
        const pad = Math.abs(dx) > Math.abs(dy) ? W / 2 + 4 : H / 2 + 4;
        const x1 = a.x + (dx / len) * pad;
        const y1 = a.y + (dy / len) * pad;
        const x2 = b.x - (dx / len) * pad;
        const y2 = b.y - (dy / len) * pad;
        const color = e.state === "bad" ? "#f07070" : e.state === "new" ? "#e8926f" : g === "cycle" && e.a === "flow" && e.b === "money" ? "#f07070" : "rgba(255,255,255,.28)";
        return (
          <line
            key={`${e.a}-${e.b}`}
            x1={x1}
            y1={y1}
            x2={x2}
            y2={y2}
            stroke={color}
            strokeWidth={e.state || color === "#f07070" ? 1.8 : 1.2}
            strokeDasharray={e.state ? "4 3" : undefined}
            className={e.state ? "animate-hm-flow" : undefined}
            markerEnd="url(#hero-arrow)"
            style={{ color }}
          />
        );
      })}
      {(Object.keys(NODES) as N[]).map((n) => {
        const p = NODES[n];
        const hidden = n === "fx" && g === "base";
        const bad = onCycle(n);
        return (
          <g key={n} style={{ opacity: hidden ? 0 : 1, transition: "opacity .6s" }}>
            <rect
              x={p.x - W / 2}
              y={p.y - H / 2}
              width={W}
              height={H}
              rx={9}
              fill={bad ? "rgba(240,112,112,.12)" : n === "fx" ? "rgba(232,146,111,.12)" : "#161513"}
              stroke={bad ? "#f07070" : n === "fx" ? "#e8926f" : "rgba(255,255,255,.14)"}
              style={{ transition: "fill .5s, stroke .5s" }}
            />
            <text x={p.x} y={p.y + 4} textAnchor="middle" className="font-hm-mono" fontSize="10.5" fill={bad ? "#ffb4b4" : "rgba(243,238,230,.85)"}>
              {p.l}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function StepLine({ s }: { s: Step }) {
  if (s.k === "user")
    return (
      <p className="flex gap-2.5 text-white">
        <span className="font-hm-mono text-gold-2">›</span>
        {s.t}
      </p>
    );
  if (s.k === "tool")
    return (
      <div>
        <p className="font-hm-mono flex items-center gap-2 text-[11.5px] text-white/80">
          <span className="rounded bg-gold-2/15 px-1.5 py-0.5 text-[10px] tracking-wide text-gold-2 uppercase">mcp</span>
          {s.t}
        </p>
        <p className="font-hm-mono mt-1 pl-1 text-[11px] text-white/65">└ {s.out}</p>
      </div>
    );
  if (s.k === "edit")
    return (
      <p className="font-hm-mono flex items-center gap-2 text-[11.5px] text-white/65">
        <span className="text-white/35">✎</span>
        {s.t}
      </p>
    );
  if (s.k === "flag")
    return (
      <div className="rounded-xl bg-[#f07070]/[.08] p-3 ring-1 ring-[#f07070]/30">
        <p className="flex items-start gap-2 text-[12.5px] text-[#ffb4b4]">
          <CircleAlert className="mt-0.5 size-3.5 flex-none" aria-hidden />
          {s.t}
        </p>
        <p className="font-hm-mono mt-1.5 pl-5.5 text-[11px] text-white/60">Fix: {s.fix}</p>
      </div>
    );
  return (
    <p className="font-hm-mono flex items-center gap-2 text-[11.5px] text-emerald-300">
      <Check className="size-3.5" aria-hidden />
      {s.t}
    </p>
  );
}

function SessionReplay() {
  const [n, setN] = useState(1);
  useEffect(() => {
    const id = window.setTimeout(() => setN((v) => (v >= SESSION.length + 2 ? 1 : v + 1)), n >= SESSION.length ? 2600 : 1250);
    return () => window.clearTimeout(id);
  }, [n]);
  const shown = SESSION.slice(0, Math.min(n, SESSION.length));
  const g = shown.at(-1)!.g;
  return (
    <div className="overflow-hidden rounded-[22px] bg-[#0b0a09] shadow-[0_60px_120px_-40px_rgba(217,119,87,.35)] ring-1 ring-white/10">
      <div className="flex items-center gap-2 border-b border-white/[.07] px-4 py-3">
        <span className="flex gap-1.5" aria-hidden>
          <i className="size-2.5 rounded-full bg-white/15" />
          <i className="size-2.5 rounded-full bg-white/15" />
          <i className="size-2.5 rounded-full bg-white/15" />
        </span>
        <span className="font-hm-mono ml-2 text-[11px] text-white/60">agent session · shop</span>
        <span className="font-hm-mono ml-auto inline-flex items-center gap-1.5 rounded-full bg-emerald-400/10 px-2.5 py-1 text-[10.5px] text-emerald-300">
          <i className="animate-hm-ping size-1.5 rounded-full bg-emerald-400" aria-hidden /> live graph
        </span>
      </div>
      <div className="grid md:grid-cols-[1fr_1.05fr]">
        <div className="grid h-[300px] content-start gap-3 overflow-hidden border-white/[.07] px-4 py-4 text-[13px] md:border-r" aria-hidden>
          {shown.map((x, i) => (
            <div key={i} className="animate-hm-in">
              <StepLine s={x.s} />
            </div>
          ))}
        </div>
        <div className="flex flex-col justify-between gap-3 p-4">
          <div className="rounded-2xl bg-white/[.02] p-2 ring-1 ring-white/[.06]">
            <SessionGraph g={g} />
          </div>
          <dl className="grid grid-cols-3 gap-2 text-center">
            {[
              [g === "base" ? "0" : "+1", "files"],
              [g === "base" ? "0" : g === "cycle" ? "+2" : "+2", "imports"],
              [g === "cycle" ? "1" : "0", "problems"],
            ].map(([v, l]) => (
              <div key={l} className="rounded-xl bg-white/[.03] px-2 py-2.5 ring-1 ring-white/[.06]">
                <dd className={`text-[17px] leading-none font-medium tracking-[-0.02em] ${l === "problems" && v !== "0" ? "text-[#f07070]" : "text-white"}`}>{v}</dd>
                <dt className="font-hm-mono mt-1 text-[9.5px] tracking-[0.1em] text-white/60 uppercase">{l}</dt>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}

export function Hero({ host }: { host: string }) {
  return (
    <section aria-labelledby="hero-title" className="relative isolate overflow-hidden bg-black text-white">
      <div className="hm-dots pointer-events-none absolute inset-0 -z-10 [mask-image:radial-gradient(70%_60%_at_70%_35%,#000,transparent)]" aria-hidden />
      <div className="hm-aurora pointer-events-none absolute -top-[20%] right-[-15%] -z-10 size-[820px] rounded-full blur-3xl" aria-hidden />
      <div className="hm-grid pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[55%] [mask-image:linear-gradient(to_top,#000,transparent)]" aria-hidden />

      <div className="mx-auto grid max-w-[1240px] items-center gap-14 px-5 pt-14 pb-20 md:px-8 lg:grid-cols-[1fr_1.15fr] lg:gap-12 lg:pt-20 lg:pb-24">
        <div id="search" className="min-w-0 scroll-mt-24">
          <a
            href="#agents"
            className="animate-hm-in group mb-8 inline-flex max-w-full items-center gap-2.5 rounded-full py-1 pr-3 pl-1 text-[12.5px] text-white/70 ring-1 ring-white/12 transition-colors hover:text-white hover:ring-white/30"
          >
            <span className="flex-none rounded-full bg-gold-2 px-2 py-0.5 text-[11px] font-medium text-coal">New</span>
            <span className="truncate">MCP server, live sessions and health checks for coding agents</span>
            <ArrowRight className="size-3.5 flex-none transition-transform group-hover:translate-x-0.5" aria-hidden />
          </a>
          <h1 id="hero-title" className="animate-hm-in text-[clamp(42px,5.6vw,72px)] leading-[1.0] font-medium tracking-[-0.045em] [animation-delay:80ms]">
            Your agent writes the code.
            <br />
            <span className="hm-shine">See what it did to the wiring.</span>
          </h1>
          <p className="animate-hm-in mt-6 max-w-[520px] text-[17px] leading-relaxed text-white/65 [animation-delay:160ms]">
            RepoMind gives AI coding agents the exact import graph of your repository, keeps it live while they edit, and flags the cycles, broken imports and tangled
            layers a change introduces, with the fix. Every answer comes from your source, never a guess.
          </p>
          <div className="animate-hm-in mt-8 max-w-[520px] [animation-delay:240ms]">
            <p className="font-hm-mono mb-2.5 text-[11px] tracking-[0.12em] text-white/60 uppercase">Add it to Claude Code</p>
            <CopyCommand command={MCP_ADD} />
          </div>
          <div className="animate-hm-in mt-7 max-w-[520px] [animation-delay:320ms]">
            <p className="font-hm-mono mb-2.5 text-[11px] tracking-[0.12em] text-white/60 uppercase">Or map any public repo</p>
            <RepoSearch host={host} />
          </div>
        </div>

        <div className="animate-hm-in relative min-w-0 [animation-delay:200ms]">
          <SessionReplay />
          <div className="animate-hm-float absolute -bottom-6 -left-4 hidden rounded-2xl bg-cream px-4 py-3 text-coal shadow-[0_30px_60px_-20px_rgba(0,0,0,.7)] lg:block">
            <p className="font-hm-mono text-[10px] tracking-[0.12em] text-coal/80 uppercase">every tool call</p>
            <p className="text-[22px] leading-none font-medium tracking-[-0.03em]">≤ 60 ms</p>
            <p className="mt-1 text-[11.5px] text-coal/80">median, 5,000-file repo</p>
          </div>
        </div>
      </div>

      <div className="border-t border-white/[.08]">
        <div className="mx-auto flex max-w-[1240px] items-center gap-8 px-5 py-6 md:px-8">
          <Eyebrow dark className="hidden flex-none text-white/60 md:block">
            Mapped from source
          </Eyebrow>
          <div className="hm-pause relative flex min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)]">
            <ul className="animate-hm-marquee flex flex-none gap-10 pr-10">
              {[...FEATURED, ...FEATURED].map((r, i) => (
                <li key={`${r}-${i}`} aria-hidden={i >= FEATURED.length || undefined}>
                  <Link href={`/${r}`} tabIndex={i >= FEATURED.length ? -1 : undefined} className="font-hm-mono text-[13.5px] whitespace-nowrap text-white/65 transition-colors hover:text-white">
                    {r}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ───────────────────────── the problem ───────────────────────── */

const PROBLEMS = [
  {
    I: ScanSearch,
    t: "Agents explore by grep.",
    d: "Before an edit, an agent lists folders and opens files to guess what depends on what. It burns tokens and still misses the importer three folders away.",
  },
  {
    I: Unlink,
    t: "Structure drifts quietly.",
    d: "A helper imports a feature module, a utility imports the page that uses it. Tests pass. The cycle ships, and the next change gets harder.",
  },
  {
    I: FileSearch,
    t: "Diffs hide the shape.",
    d: "A 40-file pull request tells you which lines changed, not which dependencies appeared, which layers it crossed, or what now leans on what.",
  },
];

export function Problem() {
  return (
    <section aria-labelledby="problem-title" className="bg-black py-28 md:py-36">
      <Wrap>
        <Reveal className="mx-auto max-w-[900px] text-center">
          <Eyebrow>The AI-coding gap</Eyebrow>
          <h2 id="problem-title" className="mt-5 text-[clamp(34px,4.6vw,60px)] leading-[1.05] font-medium tracking-[-0.04em] text-ink">
            Code is written faster than anyone can read it. <span className="text-dim">Including the agent that wrote it.</span>
          </h2>
        </Reveal>
        <div className="mt-16 grid gap-5 md:grid-cols-3">
          {PROBLEMS.map((p, i) => (
            <Reveal key={p.t} delay={i * 110}>
              <article className="hm-card group h-full rounded-[28px] border border-line bg-mist/50 p-7 md:p-8">
                <span className="grid size-11 place-items-center rounded-2xl bg-black ring-1 ring-line transition-colors group-hover:ring-gold/50">
                  <p.I className="size-5 text-gold-ink" aria-hidden />
                </span>
                <h3 className="mt-10 text-[21px] font-medium tracking-[-0.02em] text-ink">{p.t}</h3>
                <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{p.d}</p>
              </article>
            </Reveal>
          ))}
        </div>
      </Wrap>
    </section>
  );
}

/* ───────────────────────── how it works ───────────────────────── */

const STEPS: { n: string; t: string; d: string; code: ReactNode }[] = [
  {
    n: "01",
    t: "Connect once",
    d: "One command adds the MCP server. It watches the folder and keeps the graph current as files change: about 120 ms per edit on a 10,000-file repo.",
    code: (
      <>
        <span className="text-white/60">$ </span>
        <span className="text-white">{MCP_ADD}</span>
        {"\n"}
        <span className="text-emerald-300">✓ </span>
        <span className="text-white/60">repomind: 8 tools, watching ./</span>
      </>
    ),
  },
  {
    n: "02",
    t: "The agent asks before it edits",
    d: "Instead of grepping, it asks what depends on a file, how two files connect, and what a change would break, and gets an exact answer in milliseconds.",
    code: (
      <>
        <span className="text-gold-2">repomind_check_change</span>
        <span className="text-white/60"> lib/money.ts</span>
        {"\n"}
        <span className="text-white/80">Blast radius: 14 files (6 directly)</span>
        {"\n"}
        <span className="text-white/60">Entry points affected (3): app/checkout/page.tsx, …</span>
      </>
    ),
  },
  {
    n: "03",
    t: "It checks its work before handing back",
    d: "The session report lists what changed structurally since the agent connected, and the problems it introduced, each with an instruction to fix it.",
    code: (
      <>
        <span className="text-gold-2">repomind_session_report</span>
        {"\n"}
        <span className="text-white/80">Problems to fix before you finish (1):</span>
        {"\n"}
        <span className="text-[#ffb4b4]">  [error] New import cycle between lib/fx.ts, …</span>
        {"\n"}
        <span className="text-white/60">    Fix: move the shared code into a new module…</span>
      </>
    ),
  },
];

export function HowItWorks() {
  return (
    <section id="agents" aria-labelledby="how-title" className="scroll-mt-16 border-t border-line bg-black py-28 md:py-36">
      <Wrap>
        <div className="grid items-end gap-8 md:grid-cols-[1.4fr_1fr] md:gap-16">
          <Reveal>
            <Eyebrow>For coding agents</Eyebrow>
            <h2 id="how-title" className="mt-5 text-[clamp(34px,4.4vw,58px)] leading-[1.06] font-medium tracking-[-0.04em] text-ink">
              The import graph, inside the agent&rsquo;s loop.
            </h2>
          </Reveal>
          <Reveal delay={120}>
            <p className="max-w-[420px] text-[16px] leading-relaxed text-ink-2">
              Works with any MCP client: Claude Code, Cursor, VS Code, Windsurf. Runs on your machine; your code never leaves it.
            </p>
          </Reveal>
        </div>
        <div className="relative mt-16">
          <div className="pointer-events-none absolute top-[54px] right-[8%] left-[8%] hidden h-px bg-gradient-to-r from-transparent via-gold/40 to-transparent lg:block" aria-hidden />
          <ol className="grid gap-5 lg:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.n} className="h-full">
                <Reveal delay={i * 130} className="hm-card flex h-full flex-col rounded-[28px] border border-line bg-paper p-6 md:p-7">
                  <span className="font-hm-mono relative grid size-12 place-items-center rounded-full bg-black text-[13px] text-gold-2 ring-1 ring-gold/40">{s.n}</span>
                  <h3 className="mt-8 text-[21px] font-medium tracking-[-0.02em] text-ink">{s.t}</h3>
                  <p className="mt-3 flex-1 text-[15px] leading-relaxed text-ink-2">{s.d}</p>
                  <pre className="font-hm-mono mt-7 rounded-2xl bg-black px-4 py-3.5 text-[11.5px] leading-[1.75] break-words whitespace-pre-wrap ring-1 ring-line">
                    <code>{s.code}</code>
                  </pre>
                </Reveal>
              </li>
            ))}
          </ol>
        </div>
      </Wrap>
    </section>
  );
}

/* ───────────────────────── MCP tools ───────────────────────── */

const TOOLS = [
  { I: Compass, n: "repomind_overview", w: "First, to orient", d: "Layers, areas, core files, entry points and cycles in about 2,000 tokens." },
  { I: ListTree, n: "repomind_dependents", w: "Before changing a file", d: "Everything that imports it, directly and transitively, grouped by area." },
  { I: Layers, n: "repomind_dependencies", w: "To understand a file", d: "What it imports: your files, packages and built-ins, kept apart." },
  { I: ShieldCheck, n: "repomind_check_change", w: "Before editing shared code", d: "Blast radius, affected entry points, layer and cycle warnings, open flags." },
  { I: ScanSearch, n: "repomind_find", w: "Instead of listing folders", d: "Ranks files by name, folder and how widely they're used. No file reads." },
  { I: Route, n: "repomind_path", w: "To explain a dependency", d: "The shortest chain of imports from one file to another, either way." },
  { I: CopyCheck, n: "repomind_similar_functions", w: "Before writing a helper", d: "Existing functions that already do the same thing, matched by structure." },
  { I: Sparkles, n: "repomind_session_report", w: "Before finishing", d: "Problems to fix with instructions, then every structural change." },
];

export function Tools() {
  const [active, setActive] = useState(3);
  const [ref, seen] = useInView<HTMLDivElement>(0.3);
  useEffect(() => {
    if (!seen) return;
    const id = window.setTimeout(() => setActive((v) => (v + 1) % TOOLS.length), 3200);
    return () => window.clearTimeout(id);
  }, [active, seen]);
  return (
    <section aria-labelledby="tools-title" className="relative overflow-hidden bg-plum text-white">
      <div className="hm-dots pointer-events-none absolute inset-0" aria-hidden />
      <div className="pointer-events-none absolute -bottom-60 -left-40 size-[700px] rounded-full bg-[radial-gradient(closest-side,rgba(0,0,0,.35),transparent)]" aria-hidden />
      <Wrap className="relative py-28 md:py-32">
        <div ref={ref} className="grid gap-14 lg:grid-cols-[1fr_1.25fr] lg:gap-16">
          <Reveal>
            <Eyebrow dark className="!text-cream/80">
              Eight tools
            </Eyebrow>
            <h2 id="tools-title" className="mt-5 text-[clamp(36px,4.6vw,60px)] leading-[1.03] font-medium tracking-[-0.045em]">
              Described by <span className="text-black/55">when</span> to call them.
            </h2>
            <p className="mt-6 max-w-[440px] text-[16px] leading-relaxed text-white/80">
              Each tool tells the agent the moment it&rsquo;s useful, answers in compact text under 200 lines, and returns structured data too. Unknown paths come back with
              the closest real ones.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link href="/-/docs/coding-agents" className={`${pill} bg-cream text-coal hover:shadow-[0_0_0_4px_rgba(255,255,255,.2)]`}>
                Set it up <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </div>
          </Reveal>
          <ul className="grid gap-2">
            {TOOLS.map((t, i) => {
              const on = i === active;
              return (
                <li key={t.n}>
                  <button
                    type="button"
                    onClick={() => setActive(i)}
                    aria-pressed={on}
                    className={`grid w-full grid-cols-[auto_1fr] items-start gap-4 rounded-2xl px-4 py-3.5 text-left transition-all duration-500 ${on ? "bg-black/45 ring-1 ring-white/15" : "hover:bg-black/20"}`}
                  >
                    <span className={`grid size-10 place-items-center rounded-xl transition-colors ${on ? "bg-cream text-coal" : "bg-black/25 text-white/80"}`}>
                      <t.I className="size-4.5" aria-hidden />
                    </span>
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                        <code className="font-hm-mono text-[13.5px] text-white">{t.n}</code>
                        <span className="text-[12px] text-white/60">{t.w}</span>
                      </span>
                      <span className={`grid transition-[grid-template-rows] duration-500 ease-out-expo ${on ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
                        <span className="overflow-hidden">
                          <span className="block pt-1.5 text-[14px] leading-relaxed text-white/80">{t.d}</span>
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </Wrap>
    </section>
  );
}

/* ───────────────────────── health flags ───────────────────────── */

const FLAGS = [
  {
    I: CircleAlert,
    sev: "error",
    k: "New import cycle",
    m: "lib/fx.ts → checkout/flow.ts → lib/money.ts → lib/fx.ts",
    fix: "Move the code they share into a module that imports none of them.",
  },
  { I: Unlink, sev: "error", k: "Broken import", m: 'ui/button.tsx imports "../lib/fomat"', fix: "Fix the path or create the missing module." },
  {
    I: Layers,
    sev: "warning",
    k: "Against the layering",
    m: "lib/fmt.ts (layer 1) now imports ui/button.tsx (layer 2)",
    fix: "Move what it needs down, or have the caller pass it in.",
  },
  { I: TriangleAlert, sev: "warning", k: "Growing god file", m: "lib/utils.ts: 1,240 lines, threshold 610", fix: "Split it by responsibility into smaller modules." },
  { I: Waypoints, sev: "warning", k: "Cycle grew", m: "An existing 3-file cycle now spans 5 files", fix: "Remove the imports that close the loop." },
  { I: FileSearch, sev: "info", k: "Unused new file", m: "lib/format-v2.ts is new and nothing imports it", fix: "Import it where it's meant to be used, or delete it." },
] as const;

const SEV = {
  error: { dot: "bg-[#f07070]", text: "text-[#ffb4b4]", ring: "ring-[#f07070]/25", label: "error" },
  warning: { dot: "bg-[#e2b65c]", text: "text-[#f1d08f]", ring: "ring-[#e2b65c]/25", label: "warning" },
  info: { dot: "bg-[#7aa8f0]", text: "text-[#b4cdf6]", ring: "ring-[#7aa8f0]/25", label: "note" },
} as const;

export function Flags() {
  return (
    <section id="flags" aria-labelledby="flags-title" className="scroll-mt-16 bg-black py-28 md:py-36">
      <Wrap>
        <div className="grid items-end gap-8 md:grid-cols-[1.4fr_1fr] md:gap-16">
          <Reveal>
            <Eyebrow>Health checks</Eyebrow>
            <h2 id="flags-title" className="mt-5 text-[clamp(34px,4.4vw,58px)] leading-[1.06] font-medium tracking-[-0.04em] text-ink">
              Only what the change introduced. <span className="text-gold-ink">Never your old debt.</span>
            </h2>
          </Reveal>
          <Reveal delay={120}>
            <p className="max-w-[420px] text-[16px] leading-relaxed text-ink-2">
              Every check compares against where the session or branch started. Thresholds come from your own repository, and every flag carries a fix your agent can act
              on.
            </p>
          </Reveal>
        </div>
        <div className="mt-16 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {FLAGS.map((f, i) => {
            const s = SEV[f.sev];
            return (
              <Reveal key={f.k} delay={(i % 3) * 100}>
                <article className={`hm-card group flex h-full flex-col rounded-[24px] border border-line bg-paper p-6`}>
                  <div className="flex items-center justify-between">
                    <span className={`grid size-10 place-items-center rounded-xl bg-black ring-1 ${s.ring}`}>
                      <f.I className={`size-4.5 ${s.text}`} aria-hidden />
                    </span>
                    <span className={`font-hm-mono inline-flex items-center gap-1.5 rounded-full bg-black px-2.5 py-1 text-[10.5px] tracking-wide uppercase ring-1 ${s.ring} ${s.text}`}>
                      <i className={`size-1.5 rounded-full ${s.dot}`} aria-hidden />
                      {s.label}
                    </span>
                  </div>
                  <h3 className="mt-7 text-[19px] font-medium tracking-[-0.02em] text-ink">{f.k}</h3>
                  <p className="font-hm-mono mt-2 text-[12px] leading-relaxed break-words text-ink-2">{f.m}</p>
                  <p className="mt-auto pt-6 text-[13.5px] leading-relaxed text-dim">
                    <span className="font-medium text-ink">Fix: </span>
                    {f.fix}
                  </p>
                </article>
              </Reveal>
            );
          })}
        </div>
      </Wrap>
    </section>
  );
}

/* ───────────────────────── live terminal ───────────────────────── */

const LIVE_LINES = [
  { t: "14:02:11", m: "files +1 · imports +2", s: "edits, 96 ms" },
  { t: "14:02:13", m: "imports +1 · 1 NEW CYCLE", s: "edits, 88 ms", bad: true },
  { t: "14:02:13", m: "ERROR New import cycle between lib/fx.ts, checkout/flow.ts", flag: "error" },
  { t: "14:02:40", m: "imports -1 · 1 cycle resolved", s: "edits, 91 ms" },
  { t: "14:03:02", m: "files +2 · imports +5 · packages +1", s: "files, 210 ms" },
  { t: "14:03:02", m: "NOTE lib/format-v2.ts is new and nothing imports it", flag: "info" },
  { t: "14:03:30", m: "session ended: claude-code (add currency conversion)", session: true },
];

export function Live() {
  const [ref, seen] = useInView<HTMLDivElement>(0.3);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!seen) return;
    const id = window.setTimeout(() => setN((v) => (v >= LIVE_LINES.length + 3 ? 0 : v + 1)), n === 0 ? 500 : 1100);
    return () => window.clearTimeout(id);
  }, [n, seen]);
  return (
    <section aria-labelledby="live-title" className="border-t border-line bg-black py-28 md:py-36">
      <Wrap className="grid items-center gap-14 lg:grid-cols-[1fr_1.2fr]">
        <Reveal>
          <Eyebrow>For you, watching</Eyebrow>
          <h2 id="live-title" className="mt-5 text-[clamp(34px,4.4vw,58px)] leading-[1.06] font-medium tracking-[-0.04em] text-ink">
            Watch the structure change as the agent types.
          </h2>
          <p className="mt-6 max-w-[460px] text-[16px] leading-relaxed text-ink-2">
            <code className="font-hm-mono rounded-md bg-mist px-1.5 py-0.5 text-[14px] text-ink ring-1 ring-line">repomind live</code> prints one line per structural change,
            and every problem the moment it appears. Saves that change nothing structural stay silent.
          </p>
          <ul className="mt-8 grid gap-3 text-[14.5px] text-ink-2">
            {["Sessions recorded locally in .repomind/, never uploaded", "A token-guarded local API and event stream for your own tools", "Report any session later: repomind report"].map(
              (t) => (
                <li key={t} className="flex items-start gap-3">
                  <Check className="mt-0.5 size-4 flex-none text-gold-ink" aria-hidden />
                  {t}
                </li>
              ),
            )}
          </ul>
        </Reveal>
        <Reveal delay={140}>
          <div ref={ref} className="overflow-hidden rounded-[22px] bg-[#0b0a09] shadow-[0_40px_90px_-30px_rgba(0,0,0,.9)] ring-1 ring-white/10">
            <div className="flex items-center gap-1.5 border-b border-white/[.07] px-5 py-3">
              <i className="size-2.5 rounded-full bg-white/15" />
              <i className="size-2.5 rounded-full bg-white/15" />
              <i className="size-2.5 rounded-full bg-white/15" />
              <span className="font-hm-mono ml-3 text-[11px] text-white/60">~/shop · repomind live</span>
              <Radio className="ml-auto size-3.5 text-emerald-400" aria-hidden />
            </div>
            <div className="font-hm-mono grid h-[330px] content-start gap-2 px-5 py-5 text-[12px] leading-relaxed" aria-hidden>
              <p className="text-white">
                <span className="font-medium">RepoMind live</span> <span className="text-white/60">· ~/shop</span>
              </p>
              <p className="text-white/60">  1,284 files · 4,410 imports · 0 cycles · watching for changes</p>
              <p className="mb-2 text-white/60">  Agents: claude mcp add repomind -- npx -y repomind mcp</p>
              {LIVE_LINES.slice(0, n).map((l, i) => (
                <p
                  key={i}
                  className={`animate-hm-in ${l.flag === "error" ? "text-[#f07070]" : l.flag === "info" ? "text-white/60" : l.bad ? "text-[#e2b65c]" : l.session ? "text-[#8fd0e0]" : "text-white/80"}`}
                >
                  <span className="text-white/35">{l.t}</span>  {l.m}
                  {l.s && <span className="text-white/35">  ({l.s})</span>}
                </p>
              ))}
              {n <= LIVE_LINES.length && <span className="animate-hm-blink mt-1 inline-block h-3.5 w-[7px] bg-white/80" />}
            </div>
          </div>
        </Reveal>
      </Wrap>
    </section>
  );
}

/* ───────────────────────── CI ───────────────────────── */

export function Ci() {
  return (
    <section aria-labelledby="ci-title" className="bg-mist py-28 md:py-36">
      <Wrap className="grid items-center gap-14 lg:grid-cols-[1.15fr_1fr]">
        <Reveal className="order-2 min-w-0 lg:order-1">
          <div className="overflow-hidden rounded-[22px] border border-line bg-paper shadow-[0_40px_90px_-40px_rgba(0,0,0,.9)]">
            <div className="flex items-center gap-2.5 border-b border-line px-5 py-3.5">
              <GitPullRequest className="size-4 text-emerald-400" aria-hidden />
              <span className="text-[13.5px] font-medium text-ink">feat: currency conversion</span>
              <span className="font-hm-mono ml-auto hidden text-[11px] text-dim sm:inline">#482 · files changed 12</span>
            </div>
            <div className="border-b border-line bg-black/40 px-5 py-2.5">
              <p className="font-hm-mono text-[11.5px] text-dim">src/lib/fx.ts</p>
            </div>
            <div tabIndex={0} role="group" aria-label="Changed lines in src/lib/fx.ts" className="font-hm-mono overflow-x-auto text-[12px] leading-[1.9] whitespace-nowrap">
              <p className="px-5 text-ink-2">
                <span className="mr-4 inline-block w-5 text-right text-dim">1</span>
                <span className="text-gold-2">import</span> {"{ rate }"} <span className="text-gold-2">from</span> <span className="text-[#a8c4f0]">&quot;./rates&quot;</span>
              </p>
              <p className="bg-emerald-400/[.06] px-5 text-ink-2">
                <span className="mr-4 inline-block w-5 text-right text-dim">2</span>
                <span className="text-gold-2">import</span> {"{ total }"} <span className="text-gold-2">from</span>{" "}
                <span className="text-[#a8c4f0]">&quot;../checkout/flow&quot;</span>
              </p>
            </div>
            <div className="m-4 rounded-2xl border border-[#f07070]/30 bg-[#f07070]/[.06] p-4">
              <p className="flex items-center gap-2 text-[13px] font-medium text-[#ffb4b4]">
                <CircleAlert className="size-4" aria-hidden /> RepoMind cycle-introduced
              </p>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-2">New import cycle between src/checkout/flow.ts, src/lib/fx.ts, src/lib/money.ts.</p>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-dim">Break the cycle: move the code they share into a new module that imports none of them.</p>
            </div>
            <div className="flex items-center gap-3 border-t border-line px-5 py-3.5">
              <X className="size-4 text-[#f07070]" aria-hidden />
              <span className="text-[13px] text-ink">repomind check</span>
              <span className="text-[12.5px] text-dim">1 error · 1 note</span>
            </div>
          </div>
        </Reveal>
        <Reveal delay={120} className="order-1 min-w-0 lg:order-2">
          <Eyebrow>In CI</Eyebrow>
          <h2 id="ci-title" className="mt-5 text-[clamp(34px,4.4vw,58px)] leading-[1.06] font-medium tracking-[-0.04em] text-ink">
            The same checks, on every pull request.
          </h2>
          <p className="mt-6 max-w-[460px] text-[16px] leading-relaxed text-ink-2">
            <code className="font-hm-mono text-[14px] text-ink">repomind check --base origin/main</code> annotates the exact line. Errors fail the build; warnings and notes
            inform without blocking.
          </p>
          <pre tabIndex={0} aria-label="GitHub Actions workflow" className="font-hm-mono mt-8 overflow-x-auto rounded-2xl bg-black px-5 py-4 text-[12px] leading-[1.85] ring-1 ring-line">
            <code>
              <span className="text-white/60"># .github/workflows/structure.yml</span>
              {"\n"}
              <span className="text-gold-2">- uses</span>
              <span className="text-white">: actions/checkout@v4</span>
              {"\n"}
              <span className="text-white/60">  with: {"{ fetch-depth: 0 }"}</span>
              {"\n"}
              <span className="text-gold-2">- run</span>
              <span className="text-white">: npx -y repomind check --base origin/main</span>
            </code>
          </pre>
        </Reveal>
      </Wrap>
    </section>
  );
}

/* ───────────────────────── comparison ───────────────────────── */

const ROWS: { t: string; v: [boolean | "some", boolean | "some", boolean] }[] = [
  { t: "Sees every importer of a file, across the whole repo", v: [false, "some", true] },
  { t: "Follows tsconfig paths, workspaces and re-exports", v: [false, "some", true] },
  { t: "Same answer for the same code, every time", v: [true, false, true] },
  { t: "Updates while the agent edits", v: [false, false, true] },
  { t: "Flags only what this change introduced", v: [false, false, true] },
  { t: "Answers without spending tokens on file reads", v: [false, false, true] },
];

function Mark({ v }: { v: boolean | "some" }) {
  if (v === "some") return <span className="font-hm-mono text-[9.5px] tracking-wide text-dim uppercase md:text-[11px]">partly</span>;
  return v ? (
    <span className="mx-auto grid size-7 place-items-center rounded-full bg-gold/15 text-gold-2">
      <Check className="size-4" aria-label="Yes" />
    </span>
  ) : (
    <span className="mx-auto grid size-7 place-items-center rounded-full text-dim/60">
      <X className="size-4" aria-label="No" />
    </span>
  );
}

export function Compare() {
  return (
    <section aria-labelledby="compare-title" className="bg-black py-28 md:py-36">
      <Wrap>
        <Reveal className="mx-auto max-w-[820px] text-center">
          <Eyebrow>Why a graph</Eyebrow>
          <h2 id="compare-title" className="mt-5 text-[clamp(34px,4.4vw,58px)] leading-[1.06] font-medium tracking-[-0.04em] text-ink">
            Searching text is not the same as knowing the structure.
          </h2>
        </Reveal>
        <Reveal className="mt-14">
          <div className="overflow-hidden rounded-[28px] border border-line bg-paper">
            <table className="w-full table-fixed text-left">
              <caption className="sr-only">How RepoMind compares to agents exploring by text search or by reading files</caption>
              <thead>
                <tr className="border-b border-line">
                  <th scope="col" className="px-4 py-5 text-[12px] font-normal text-dim md:px-8 md:text-[13px]">
                    What the agent gets
                  </th>
                  <th scope="col" className="w-[58px] px-1 py-5 text-center text-[11.5px] font-medium text-ink-2 md:w-[150px] md:px-4 md:text-[13px]">
                    grep<span className="hidden md:inline"> &amp; ls</span>
                  </th>
                  <th scope="col" className="w-[64px] px-1 py-5 text-center text-[11.5px] font-medium text-ink-2 md:w-[150px] md:px-4 md:text-[13px]">
                    Reading<span className="hidden md:inline"> files</span>
                  </th>
                  <th scope="col" className="w-[78px] bg-gold/[.07] px-1 py-5 text-center text-[11.5px] font-medium text-gold-2 md:w-[170px] md:px-4 md:text-[13px]">
                    RepoMind
                  </th>
                </tr>
              </thead>
              <tbody>
                {ROWS.map((r, i) => (
                  <tr key={r.t} className={i ? "border-t border-line" : ""}>
                    <th scope="row" className="px-4 py-4.5 text-[13px] font-normal text-ink md:px-8 md:text-[14.5px]">
                      {r.t}
                    </th>
                    <td className="px-4 py-4.5 text-center">
                      <Mark v={r.v[0]} />
                    </td>
                    <td className="px-4 py-4.5 text-center">
                      <Mark v={r.v[1]} />
                    </td>
                    <td className="bg-gold/[.07] px-4 py-4.5 text-center">
                      <Mark v={r.v[2]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Reveal>
      </Wrap>
    </section>
  );
}

/* ───────────────────────── closing call to action ───────────────────────── */

export function FinalCta() {
  return (
    <section aria-labelledby="cta-title" className="bg-black pb-28 md:pb-36">
      <Wrap>
        <Reveal>
          <div className="relative isolate overflow-hidden rounded-[36px] px-6 py-20 text-center ring-1 ring-white/10 md:px-12 md:py-28">
            <div className="hm-aurora pointer-events-none absolute top-1/2 left-1/2 -z-10 size-[900px] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl" aria-hidden />
            <div className="hm-grid pointer-events-none absolute inset-0 -z-10 opacity-60 [mask-image:radial-gradient(60%_60%_at_50%_50%,#000,transparent)]" aria-hidden />
            <GitBranch className="mx-auto size-7 text-gold-2" aria-hidden />
            <h2 id="cta-title" className="mx-auto mt-6 max-w-[760px] text-[clamp(36px,5vw,66px)] leading-[1.02] font-medium tracking-[-0.045em] text-white">
              Let your agent move fast. <span className="text-white/60">Keep the architecture.</span>
            </h2>
            <p className="mx-auto mt-6 max-w-[520px] text-[16.5px] leading-relaxed text-white/65">Free and open source. Runs locally. Two minutes to set up.</p>
            <div className="mx-auto mt-10 max-w-[520px]">
              <CopyCommand command={MCP_ADD} />
            </div>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/-/docs/coding-agents" className={`${pill} bg-cream text-coal hover:shadow-[0_0_0_4px_rgba(255,255,255,.14)]`}>
                Read the guide <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
              <Link href="/explore" className={`${pill} border border-white/25 text-white hover:border-white/60`}>
                Explore public maps <ArrowUpRight className="size-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden />
              </Link>
              <a href={siteConfig.links.github} target="_blank" rel="noreferrer" className={`${pill} border border-white/25 text-white hover:border-white/60`}>
                <Github className="size-4" aria-hidden /> Star on GitHub
              </a>
            </div>
          </div>
        </Reveal>
      </Wrap>
    </section>
  );
}
