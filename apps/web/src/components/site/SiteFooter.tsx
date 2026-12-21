import Link from "next/link";
import { ArrowRight, Github } from "lucide-react";
import { siteConfig } from "@/config/site";
import { Logo } from "./Logo";

type L = { t: string; href: string; ext?: boolean };

const COLS: { title: string; links: L[] }[] = [
  {
    title: "Product",
    links: [
      { t: "For coding agents", href: "/#agents" },
      { t: "Health checks", href: "/#flags" },
      { t: "Map a repo", href: "/#search" },
      { t: "Explore maps", href: "/explore" },
      { t: "About", href: "/about" },
    ],
  },
  {
    title: "Docs",
    links: [
      { t: "Getting started", href: "/-/docs/getting-started" },
      { t: "Reading the map", href: "/-/docs/reading-the-map" },
      { t: "Accuracy and limits", href: "/-/docs/accuracy-and-limits" },
      { t: "FAQ", href: "/-/docs/faq" },
    ],
  },
  {
    title: "Company",
    links: [
      { t: "Status", href: "/-/status" },
      { t: "Privacy and data", href: "/-/docs/privacy-and-data" },
      { t: "GitHub", href: siteConfig.links.github, ext: true },
      { t: "Issues", href: `${siteConfig.links.github}/issues`, ext: true },
    ],
  },
];

function A({ l, className }: { l: L; className: string }) {
  return l.ext ? (
    <a href={l.href} target="_blank" rel="noreferrer" className={className}>
      {l.t}
    </a>
  ) : (
    <Link href={l.href} className={className}>
      {l.t}
    </Link>
  );
}

/**
 * The marketing footer, after nasiko.com: a black band with the closing call to action,
 * gold mono column labels, an oversized faded wordmark and a mono legal line.
 */
export function SiteFooter({ cta = true }: { cta?: boolean }) {
  return (
    <footer className="relative overflow-hidden bg-black text-white [--logo-cut:#000]">
      <div className="hm-dots pointer-events-none absolute inset-0 opacity-60" aria-hidden />
      <div className="relative mx-auto max-w-[1240px] px-5 md:px-8">
        {cta && (
          <div className="border-b border-white/10 py-24 md:py-32">
            <h2 className="text-[clamp(44px,6.6vw,88px)] leading-[1.02] font-medium tracking-[-0.04em]">
              Every import.
              <br />
              Accounted for.
            </h2>
            <div className="mt-10 flex flex-wrap gap-3">
              <Link href="/#search" className="group inline-flex items-center gap-2 rounded-full bg-cream px-6 py-3 text-[15px] font-medium text-coal transition-all hover:bg-cream/90">
                Map a repo <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
              <a
                href={siteConfig.links.github}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-full border border-white/25 px-6 py-3 text-[15px] font-medium text-white transition-colors hover:border-white/60"
              >
                <Github className="size-4" aria-hidden /> Star on GitHub
              </a>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-10 pt-16 md:grid-cols-[1.6fr_repeat(3,1fr)]">
          <div className="col-span-2 md:col-span-1">
            <Logo size={22} />
            <p className="font-hm-mono mt-6 text-[11px] tracking-[0.14em] text-gold-2 uppercase">What it is</p>
            <p className="mt-2 max-w-[280px] text-[14px] leading-relaxed text-white/65">The exact import graph of your code, for the agents that write it and the people who review it. Free and open source.</p>
          </div>
          {COLS.map((c) => (
            <nav key={c.title} aria-label={c.title}>
              <p className="font-hm-mono mb-4 text-[11px] tracking-[0.14em] text-gold-2 uppercase">{c.title}</p>
              <ul className="grid gap-2.5 text-[14px]">
                {c.links.map((l) => (
                  <li key={l.t}>
                    <A l={l} className="text-white/70 transition-colors hover:text-white" />
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <p
          className="mt-16 bg-gradient-to-b from-white/[.13] to-white/[.02] bg-clip-text text-center whitespace-nowrap text-[clamp(64px,17vw,262px)] leading-[0.8] font-medium tracking-[-0.06em] text-transparent select-none"
          aria-hidden
        >
          repomind
        </p>

        <div className="font-hm-mono flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-t border-white/10 py-6 text-[11px] [&_a]:py-1.5 tracking-[0.12em] text-white/55 uppercase">
          <span>© {new Date().getFullYear()} RepoMind · Open source</span>
          <span className="flex flex-wrap gap-x-6 gap-y-2">
            <Link href="/-/terms" className="hover:text-white">
              Terms of service
            </Link>
            <Link href="/-/privacy" className="hover:text-white">
              Privacy policy
            </Link>
            <a href={siteConfig.links.creator} target="_blank" rel="noreferrer" className="hover:text-white">
              Built by Sahil Sahu
            </a>
          </span>
        </div>
      </div>
    </footer>
  );
}
