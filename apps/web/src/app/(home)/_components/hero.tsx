"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, Lock, RefreshCw } from "lucide-react";
import { HERO_MAP } from "@/content/landing/heroMap";
import { Eyebrow } from "@/components/site/motion";
import { FEATURED } from "./data";
import { RepoSearch } from "./search";

/** Lines the hero terminal plays, one at a time, then loops. */
function script(host: string) {
  const name = `${HERO_MAP.owner}/${HERO_MAP.repo}`;
  return [
    { k: "cmd", t: `open ${host}/${name}` },
    { k: "dim", t: `→ fetching ${name}@${HERO_MAP.commit.slice(0, 7)}` },
    { k: "dim", t: `→ parsing ${HERO_MAP.sourceFiles} source files` },
    { k: "dim", t: "→ resolving aliases, workspaces, re-exports" },
    { k: "ok", t: `✓ ${HERO_MAP.files} files · ${HERO_MAP.imports} imports · ${HERO_MAP.cycles} cycles` },
    { k: "ok", t: "✓ map ready in 1.8s" },
  ] as const;
}

function Terminal({ host }: { host: string }) {
  const [lines] = useState(() => script(host));
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = window.setTimeout(() => setN((v) => (v >= lines.length + 3 ? 0 : v + 1)), n === 0 ? 700 : 620);
    return () => window.clearTimeout(id);
  }, [n, lines.length]);
  return (
    <div className="w-[330px] overflow-hidden rounded-2xl bg-[#0d0a0c] shadow-[0_40px_80px_-24px_rgba(0,0,0,.7)] ring-1 ring-white/10">
      <div className="flex items-center gap-1.5 border-b border-white/[.07] px-4 py-2.5">
        <i className="size-2.5 rounded-full bg-white/15" />
        <i className="size-2.5 rounded-full bg-white/15" />
        <i className="size-2.5 rounded-full bg-white/15" />
        <span className="font-hm-mono ml-2 text-[10.5px] tracking-[0.12em] text-white/40 uppercase">repomind · analysis</span>
      </div>
      <div className="font-hm-mono grid h-[150px] content-start gap-1.5 px-4 py-3.5 text-[11.5px] leading-snug" aria-hidden>
        {lines.slice(0, n).map((l) => (
          <p key={l.t} className={`animate-hm-in ${l.k === "cmd" ? "text-white" : l.k === "ok" ? "text-gold-2" : "text-white/50"}`}>
            {l.k === "cmd" && <span className="text-white/40">$ </span>}
            {l.t}
          </p>
        ))}
        {n <= lines.length && <span className="animate-hm-blink inline-block h-3.5 w-[7px] bg-white/80" />}
      </div>
    </div>
  );
}

function ProductWindow({ host }: { host: string }) {
  const name = `${HERO_MAP.owner}/${HERO_MAP.repo}`;
  return (
    <div className="overflow-hidden rounded-[20px] bg-white text-ink shadow-[0_50px_120px_-30px_rgba(226,194,126,.28)] ring-1 ring-white/10">
      <div className="flex items-center gap-3 border-b border-line bg-mist px-4 py-3">
        <span className="flex gap-1.5" aria-hidden>
          <i className="size-2.5 rounded-full bg-line-2" />
          <i className="size-2.5 rounded-full bg-line-2" />
          <i className="size-2.5 rounded-full bg-line-2" />
        </span>
        <span className="font-hm-mono flex min-w-0 flex-1 items-center gap-1.5 truncate rounded-full bg-white px-3 py-1 text-[11.5px] text-dim ring-1 ring-line">
          <Lock className="size-3 flex-none" aria-hidden />
          <span className="font-medium text-gold-ink">{host}</span>/{name}
        </span>
        <RefreshCw className="size-3.5 text-dim" aria-hidden />
      </div>
      <div className="flex items-center justify-between gap-4 px-5 pt-4">
        <div className="min-w-0">
          <p className="truncate text-[15px] font-medium tracking-[-0.01em]">{name}</p>
          <p className="font-hm-mono text-[10.5px] text-dim">commit {HERO_MAP.commit.slice(0, 7)} · exact, from source</p>
        </div>
        <div className="hidden gap-1 rounded-full bg-mist p-1 text-[11.5px] sm:flex" aria-hidden>
          {["Map", "Trace", "Cycles", "Hotspots"].map((t, i) => (
            <span key={t} className={`rounded-full px-2.5 py-1 ${i === 0 ? "bg-white font-medium shadow-sm ring-1 ring-line" : "text-dim"}`}>
              {t}
            </span>
          ))}
        </div>
      </div>
      <div className="px-3 pt-2 pb-1">
        {/* eslint-disable-next-line @next/next/no-img-element -- real rendered map of shadcn-ui/taxonomy */}
        <img src="/landing/hero-map-light.svg" alt={`Import map of ${name}: folders and the imports between them`} width={720} height={226} className="h-auto w-full" />
      </div>
      <dl className="grid grid-cols-4 border-t border-line text-center">
        {[
          [HERO_MAP.files, "files"],
          [HERO_MAP.imports, "imports"],
          [HERO_MAP.cycles, "cycles"],
          [HERO_MAP.entryPoints, "entry points"],
        ].map(([v, l], i) => (
          <div key={l} className={`px-2 py-3 ${i ? "border-l border-line" : ""}`}>
            <dt className="sr-only">{l}</dt>
            <dd className="text-[17px] leading-none font-medium tracking-[-0.02em]">{v}</dd>
            <dd className="font-hm-mono mt-1 text-[9.5px] tracking-[0.1em] text-dim uppercase" aria-hidden>
              {l}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Black split hero, after nasiko.com: the pitch and the search on the left, the product on the right. */
export function Hero({ host }: { host: string }) {
  return (
    <section aria-labelledby="hero-title" className="relative isolate overflow-hidden bg-black text-white">
      <div className="hm-dots pointer-events-none absolute inset-0 -z-10 [mask-image:radial-gradient(70%_60%_at_75%_40%,#000,transparent)]" aria-hidden />
      <div className="pointer-events-none absolute top-[10%] right-[-10%] -z-10 size-[620px] rounded-full bg-[radial-gradient(closest-side,rgba(226,194,126,.16),transparent)] blur-2xl" aria-hidden />

      <div className="mx-auto grid max-w-[1240px] items-center gap-14 px-5 pt-16 pb-20 md:px-8 lg:grid-cols-[1fr_1.1fr] lg:gap-12 lg:pt-20 lg:pb-16">
        <div id="search" className="min-w-0 scroll-mt-24">
          <Link
            href="/-/docs/accuracy-and-limits"
            className="animate-hm-in group mb-8 inline-flex max-w-full items-center gap-2.5 rounded-full py-1 pr-3 pl-1 text-[12.5px] text-white/70 ring-1 ring-white/12 transition-colors hover:text-white hover:ring-white/30"
          >
            <span className="flex-none rounded-full bg-gold-2 px-2 py-0.5 text-[11px] font-medium text-ink">New</span>
            <span className="truncate">99.95% import agreement on our 20-repo benchmark</span>
            <ArrowUpRight className="size-3.5 flex-none transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden />
          </Link>
          <h1 id="hero-title" className="animate-hm-in text-[clamp(42px,5.4vw,68px)] leading-[1.02] font-medium tracking-[-0.045em] [animation-delay:80ms]">
            See how code is <span className="text-gold-2">really</span> wired.
          </h1>
          <p className="animate-hm-in mt-6 max-w-[500px] text-[17px] leading-relaxed text-white/65 [animation-delay:160ms]">
            RepoMind reads every import in a GitHub repository and draws the exact map: what depends on what, where it loops, and what breaks if you change a file. No AI
            guesses, no setup.
          </p>
          <div className="animate-hm-in mt-9 [animation-delay:240ms]">
            <RepoSearch host={host} />
          </div>
          <div className="animate-hm-in mt-5 flex flex-wrap items-center gap-x-6 gap-y-2 text-[13px] text-white/55 [animation-delay:320ms]">
            <span className="inline-flex items-center gap-2">
              <i className="animate-hm-ping size-1.5 rounded-full bg-emerald-400" aria-hidden /> Free for public repos
            </span>
            <span>Open source</span>
            <Link href="/explore" className="group inline-flex items-center gap-1 text-white/80 hover:text-white">
              Explore maps <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
            </Link>
          </div>
        </div>

        <div className="animate-hm-in relative min-w-0 [animation-delay:200ms] sm:pb-28 lg:pb-32">
          <ProductWindow host={host} />
          <div className="animate-hm-float absolute bottom-0 left-[4%] hidden sm:block lg:left-[-6%]">
            <Terminal host={host} />
          </div>
        </div>
      </div>

      <div className="border-t border-white/[.08]">
        <div className="mx-auto flex max-w-[1240px] items-center gap-8 px-5 py-6 md:px-8">
          <Eyebrow dark className="hidden flex-none text-white/45 md:block">
            Mapped from source
          </Eyebrow>
          <div className="hm-pause relative flex min-w-0 flex-1 overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_8%,#000_92%,transparent)]">
            <ul className="animate-hm-marquee flex flex-none gap-10 pr-10">
              {[...FEATURED, ...FEATURED].map((r, i) => (
                <li key={`${r}-${i}`} aria-hidden={i >= FEATURED.length || undefined}>
                  <Link href={`/${r}`} tabIndex={i >= FEATURED.length ? -1 : undefined} className="font-hm-mono text-[13.5px] whitespace-nowrap text-white/55 transition-colors hover:text-white">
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
