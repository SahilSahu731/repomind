"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import { BrandMark } from "@/components/BrandMark";

const LINKS = [
  { href: "/#demo", label: "Demo" },
  { href: "/#pipeline", label: "How it works" },
  { href: "/#export", label: "Export" },
  { href: "/about", label: "About" },
];

/** Floating glass pill nav, like the reference portfolio. */
export function LandingNav() {
  const pathname = usePathname();
  const { data: session } = useSession();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className={`lx-nav ${scrolled ? "is-scrolled" : ""}`}>
      <nav aria-label="Primary navigation" className="lx-nav-pill">
        <Link href="/" className="lx-nav-brand" aria-label="RepoMind home">
          <BrandMark className="lx-nav-mark" />
          <span>RepoMind</span>
        </Link>
        <ul>
          {LINKS.map((l) => (
            <li key={l.href} className={l.href.startsWith("/#") ? "lx-hide-sm" : undefined}>
              <Link href={l.href} aria-current={pathname === l.href ? "page" : undefined}>
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
        <Link href={session?.user ? "/data-controls" : "/login"} className="lx-nav-cta">
          {session?.user ? "Account" : "Sign in"}
        </Link>
      </nav>
    </header>
  );
}
