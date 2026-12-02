"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import { BrandMark } from "@/components/BrandMark";
import { siteConfig } from "@/config/site";
import { ArrowGlyph, GitHubMark } from "../icons/Glyphs";

const LINKS = [
  { href: "/#demo", label: "Demo" },
  { href: "/#lenses", label: "Lenses" },
  { href: "/#pipeline", label: "How it works" },
  { href: "/#export", label: "Export" },
  { href: "/about", label: "About" },
];

/**
 * Full-width bar: clear over the hero, paper and a hairline once you scroll,
 * tucked away while scrolling down and back the moment you scroll up.
 */
export function LandingNav() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 12);
      setHidden(y > 480 && y > last + 2);
      if (y < last - 2) setHidden(false);
      last = y;
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const cls = ["lx-nav", scrolled && "is-scrolled", hidden && !open && "is-hidden", open && "is-open"].filter(Boolean).join(" ");

  return (
    <header className={cls}>
      <nav aria-label="Primary navigation" className="lx-nav-bar">
        <Link href="/" className="lx-nav-brand" aria-label="RepoMind home">
          <BrandMark className="lx-nav-mark" />
          <span>RepoMind</span>
        </Link>

        <ul className="lx-nav-links">
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href} aria-current={pathname === l.href ? "page" : undefined} onClick={() => setOpen(false)}>
                {l.label}
              </Link>
            </li>
          ))}
        </ul>

        <div className="lx-nav-end">
          <a href={siteConfig.links.github} target="_blank" rel="noreferrer" className="lx-nav-gh" aria-label="RepoMind on GitHub">
            <GitHubMark size={18} />
            <span>GitHub</span>
          </a>
          <Link href={session?.user ? "/data-controls" : "/login"} className="lx-btn lx-nav-cta" data-magnet>
            {session?.user ? "Account" : "Sign in"}
            <ArrowGlyph size={16} />
          </Link>
          <button
            type="button"
            className="lx-nav-toggle"
            aria-expanded={open}
            aria-controls="lx-nav-links"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((o) => !o)}
          >
            <span />
            <span />
          </button>
        </div>
      </nav>
      <div id="lx-nav-links" className="lx-nav-sheet" hidden={!open}>
        <ul>
          {LINKS.map((l, n) => (
            <li key={l.href} style={{ "--n": n } as React.CSSProperties}>
              <Link href={l.href} onClick={() => setOpen(false)}>
                <span>0{n + 1}</span>
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </header>
  );
}
