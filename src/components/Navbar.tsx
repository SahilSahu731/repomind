"use client";

import Link from "next/link";
import { useSession, signOut } from "next-auth/react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { BrandMark } from "@/components/BrandMark";
import { siteConfig } from "@/config/site";

const navLinks = [
  { href: "/#product", label: "Product" },
  { href: "/#report", label: "The report" },
  { href: "/#workflow", label: "How it works" },
  { href: "/#faq", label: "FAQ" },
  { href: "/about", label: "About" },
];

export function Navbar() {
  const { data: session } = useSession();
  const router = useRouter();
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const mobileRef = useRef<HTMLDivElement>(null);
  const mobileToggleRef = useRef<HTMLButtonElement>(null);
  const accountToggleRef = useRef<HTMLButtonElement>(null);
  const userInitial = (session?.user?.name || session?.user?.email || "R")
    .charAt(0)
    .toUpperCase();

  useEffect(() => {
    function onPointerDown(event: PointerEvent) {
      if (!dropdownRef.current?.contains(event.target as Node))
        setIsAccountOpen(false);
      if (!mobileRef.current?.contains(event.target as Node))
        setIsMobileOpen(false);
    }
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (isAccountOpen) accountToggleRef.current?.focus();
      if (isMobileOpen) mobileToggleRef.current?.focus();
      setIsAccountOpen(false);
      setIsMobileOpen(false);
    }
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [isAccountOpen, isMobileOpen]);

  async function handleLogout() {
    await signOut({ redirect: false });
    router.push("/");
    router.refresh();
  }

  return (
    <header className="editorial-header">
      <div className="editorial-container editorial-nav">
        <Link href="/" className="editorial-brand" aria-label="RepoMind home">
          <BrandMark />
          RepoMind<span className="brand-period">.</span>
        </Link>
        <nav aria-label="Primary navigation" className="desktop-navigation">
          {navLinks.map((link) => (
            <Link key={link.href} href={link.href}>
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="nav-actions">
          {session?.user ? (
            <div
              className="nav-account"
              ref={dropdownRef}
              onBlur={(event) => {
                if (
                  !event.currentTarget.contains(
                    event.relatedTarget as Node | null,
                  )
                )
                  setIsAccountOpen(false);
              }}
            >
              <button
                type="button"
                ref={accountToggleRef}
                className="account-toggle"
                onClick={() => {
                  setIsAccountOpen(!isAccountOpen);
                  setIsMobileOpen(false);
                }}
                aria-label="Account options"
                aria-expanded={isAccountOpen}
                aria-controls="account-options"
              >
                <span>{userInitial}</span>
                <span className="account-name">
                  {session.user.name ?? "Account"}
                </span>
                <ChevronDown size={14} />
              </button>
              {isAccountOpen && (
                <div id="account-options" className="account-options">
                  <p>
                    {session.user.name ?? "Your workspace"}
                    <small>{session.user.email}</small>
                  </p>
                  <Link
                    href="/user/dashboard"
                    onClick={() => setIsAccountOpen(false)}
                  >
                    <LayoutDashboard size={16} />
                    Dashboard
                  </Link>
                  <Link
                    href="/user/settings"
                    onClick={() => setIsAccountOpen(false)}
                  >
                    <Settings size={16} />
                    Settings
                  </Link>
                  <button type="button" onClick={handleLogout}>
                    <LogOut size={16} />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <Link href="/login" className="nav-sign-in">
                Sign in <ArrowUpRight size={13} />
              </Link>
              <Link href="/login" className="editorial-button nav-try">
                Get started <ArrowRight size={15} />
              </Link>
            </>
          )}
          <div ref={mobileRef} className="mobile-navigation-wrap">
            <button
              type="button"
              ref={mobileToggleRef}
              className="mobile-nav-toggle"
              onClick={() => {
                setIsMobileOpen(!isMobileOpen);
                setIsAccountOpen(false);
              }}
              aria-label={isMobileOpen ? "Close navigation" : "Open navigation"}
              aria-expanded={isMobileOpen}
              aria-controls="mobile-navigation"
            >
              {isMobileOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
            {isMobileOpen && (
              <nav
                id="mobile-navigation"
                aria-label="Mobile navigation"
                className="mobile-navigation"
              >
                {navLinks.map((link) => (
                  <Link
                    key={link.href}
                    href={link.href}
                    onClick={() => setIsMobileOpen(false)}
                  >
                    {link.label}
                    <ArrowUpRight size={16} />
                  </Link>
                ))}
                <a
                  href={siteConfig.links.github}
                  target="_blank"
                  rel="noreferrer"
                  onClick={() => setIsMobileOpen(false)}
                >
                  Find us on GitHub
                  <ArrowUpRight size={16} />
                </a>
                {!session?.user && (
                  <div className="mobile-nav-actions">
                    <Link href="/login" onClick={() => setIsMobileOpen(false)}>
                      Sign in
                    </Link>
                    <Link
                      href="/login"
                      className="editorial-button"
                      onClick={() => setIsMobileOpen(false)}
                    >
                      Get started
                      <ArrowRight size={16} />
                    </Link>
                  </div>
                )}
              </nav>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
