"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { Github, Menu, X } from "lucide-react";
import { AccountMenu } from "@/components/AccountMenu";
import { siteConfig } from "@/config/site";
import { Logo } from "./Logo";
import { listenScroll, scrollTop } from "./motion";

const LINKS = [
  { href: "/#lenses", label: "Product" },
  { href: "/explore", label: "Explore" },
  { href: "/-/docs", label: "Docs" },
  { href: "/about", label: "About" },
  { href: "/-/status", label: "Status" },
] as const;

/**
 * The marketing header, after nasiko.com: a full-width bar that is black over a black hero
 * (`tone="dark"`) and turns white with a hairline once you scroll, or on white pages.
 */
export function SiteNav({ stars, tone = "light" }: { stars: string | null; tone?: "dark" | "light" }) {
  const pathname = usePathname();
  const { data: session } = useSession();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const on = () => setScrolled(scrollTop() > 40);
    on();
    return listenScroll(on);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => setOpen(false), 0);
    return () => window.clearTimeout(id);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggleRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  const dark = tone === "dark" && !scrolled && !open;
  const current = (href: string) => !href.startsWith("/#") && (pathname === href || pathname.startsWith(`${href}/`));

  return (
    <header
      className={`sticky top-0 z-50 border-b transition-colors duration-500 ${dark ? "border-transparent bg-black text-white [--logo-cut:#000]" : "border-line bg-black/85 text-ink backdrop-blur-xl [--logo-cut:#000]"}`}
    >
      <nav aria-label="Primary" className="mx-auto flex h-[60px] max-w-[1240px] items-center gap-8 px-5 md:px-8">
        <Link href="/" aria-label="RepoMind home" className="flex-none">
          <Logo size={22} />
        </Link>
        <ul className="hidden items-center gap-1 text-[14px] lg:flex">
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link
                href={l.href}
                aria-current={current(l.href) ? "page" : undefined}
                className={`rounded-full px-3 py-1.5 transition-colors duration-300 ${dark ? "text-white/75 hover:text-white" : "text-ink-2 hover:bg-mist hover:text-ink"} aria-[current=page]:font-medium ${dark ? "aria-[current=page]:text-white" : "aria-[current=page]:text-ink"}`}
              >
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
        <div className="ml-auto flex items-center gap-2">
          <a
            href={siteConfig.links.github}
            target="_blank"
            rel="noreferrer"
            aria-label={stars ? `RepoMind on GitHub, ${stars} stars` : "RepoMind on GitHub"}
            className={`hidden items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-medium transition-colors sm:inline-flex ${dark ? "text-white/85 hover:text-white" : "text-ink-2 hover:text-ink"}`}
          >
            <Github className="size-4" aria-hidden />
            {stars && <span aria-hidden>{stars}</span>}
          </a>
          {session?.user ? (
            <AccountMenu />
          ) : (
            <Link
              href="/login"
              className={`hidden rounded-full border px-4 py-[7px] text-[13px] font-medium transition-colors sm:inline-flex ${dark ? "border-white/25 text-white hover:border-white/60" : "border-line-2 text-ink hover:border-ink"}`}
            >
              Sign in
            </Link>
          )}
          <Link
            href="/#search"
            className={`rounded-full px-4 py-[7px] text-[13px] font-medium transition-all duration-300 ${dark ? "bg-cream text-coal hover:bg-cream/90" : "bg-plum text-white hover:bg-plum-2"}`}
          >
            Map a repo
          </Link>
          <button
            ref={toggleRef}
            type="button"
            className="grid size-9 place-items-center rounded-full lg:hidden"
            aria-expanded={open}
            aria-controls="site-menu"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X className="size-5" aria-hidden /> : <Menu className="size-5" aria-hidden />}
          </button>
        </div>
      </nav>
      <div id="site-menu" hidden={!open} className="border-t border-line bg-paper px-5 pt-2 pb-6 text-ink lg:hidden">
        <ul className="grid">
          {LINKS.map((l) => (
            <li key={l.href}>
              <Link href={l.href} onClick={() => setOpen(false)} className="block border-b border-line py-3.5 text-[17px]">
                {l.label}
              </Link>
            </li>
          ))}
          {!session?.user && (
            <li>
              <Link href="/login" onClick={() => setOpen(false)} className="block border-b border-line py-3.5 text-[17px]">
                Sign in
              </Link>
            </li>
          )}
          <li>
            <a href={siteConfig.links.github} target="_blank" rel="noreferrer" className="block py-3.5 text-[17px]">
              GitHub{stars ? ` · ${stars} stars` : ""}
            </a>
          </li>
        </ul>
      </div>
    </header>
  );
}
