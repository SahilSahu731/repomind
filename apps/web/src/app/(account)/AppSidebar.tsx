"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { signOut } from "next-auth/react";
import {
  Activity,
  BookMarked,
  BookOpen,
  ChevronsUpDown,
  Compass,
  GitPullRequest,
  House,
  LogIn,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { BrandMark } from "@/components/BrandMark";
import { Logo } from "@/components/site/Logo";
import { absoluteTime, useRecentMaps } from "@/lib/useRecentMaps";
import { AccountDialogProvider, avatarUrl, useAccountDialog, type AccountProfile } from "./AccountDialog";
import { SIDEBAR_COOKIE } from "./shell";


const icon = (I: LucideIcon, size = 18) => <I size={size} strokeWidth={1.5} aria-hidden="true" />;

type Item = { label: string; icon: LucideIcon; href?: string; soon?: boolean };

const NAV: Item[] = [
  { label: "Home", icon: House, href: "/dashboard" },
  { label: "Explore", icon: Compass, href: "/explore" },
  { label: "Repositories", icon: BookMarked, soon: true },
  { label: "Pull requests", icon: GitPullRequest, soon: true },
];

/**
 * The signed-in app frame: sidebar, page, and the Settings dialog. The sidebar collapses to an
 * icon rail on wide screens (button or ⌘B / Ctrl+B) and is a drawer on phones.
 */
export function AppShell({ initialCollapsed, profile, children }: { initialCollapsed: boolean; profile: AccountProfile | null; children: ReactNode }) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  const toggle = useCallback(() => setCollapsed((c) => !c), []);

  useEffect(() => {
    document.cookie = `${SIDEBAR_COOKIE}=${collapsed ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
  }, [collapsed]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggle();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [toggle]);

  return (
    // The dialog renders inside the root so it gets the app's dark-by-default tokens.
    <div className="app-root rm-dark-default" data-collapsed={collapsed || undefined}>
      <AccountDialogProvider profile={profile}>
        <AppSidebar onToggle={toggle} profile={profile} />
        <main id="main-content" className="acct-main">
          {children}
        </main>
      </AccountDialogProvider>
    </div>
  );
}

function NavLink({ item, current }: { item: Item; current: boolean }) {
  const body = (
    <>
      {icon(item.icon)}
      <span className="app-nav-label">{item.label}</span>
      {item.soon && <span className="app-soon">Soon</span>}
    </>
  );
  if (!item.href || item.soon) {
    return (
      <span className="app-nav-item" aria-disabled="true" data-tip={`${item.label} · coming soon`}>
        {body}
      </span>
    );
  }
  return (
    <Link href={item.href} className="app-nav-item" aria-current={current ? "page" : undefined} data-tip={item.label}>
      {body}
    </Link>
  );
}

function AppSidebar({ onToggle, profile }: { onToggle: () => void; profile: AccountProfile | null }) {
  const pathname = usePathname();
  const recent = useRecentMaps();
  const [drawer, setDrawer] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  // Close the phone drawer when the route changes.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setDrawer(false);
  }

  useEffect(() => {
    if (!drawer) return;
    panel.current?.querySelector<HTMLElement>("a, button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawer(false);
        opener.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [drawer]);

  return (
    <>
      <header className="app-mobilebar">
        <button
          ref={opener}
          type="button"
          className="app-icon-btn"
          aria-label="Open navigation"
          aria-expanded={drawer}
          aria-controls="app-sidebar"
          onClick={() => setDrawer(true)}
        >
          {icon(Menu)}
        </button>
        <Link href="/dashboard" aria-label="RepoMind home" className="app-brand">
          <Logo size={20} />
        </Link>
      </header>

      {drawer && <div className="app-scrim" onClick={() => setDrawer(false)} aria-hidden="true" />}

      <aside id="app-sidebar" ref={panel} className="app-side" data-open={drawer || undefined} aria-label="App">
        <div className="app-side-head">
          <Link href="/dashboard" aria-label="RepoMind home" className="app-brand app-brand-full">
            <Logo size={20} />
          </Link>
          {/* Collapsed: the mark, which turns into the "open" icon on hover, like Claude's rail. */}
          <button type="button" className="app-icon-btn app-rail-open" aria-label="Expand sidebar" aria-keyshortcuts="Control+B Meta+B" data-tip="Expand sidebar · Ctrl/⌘ B" onClick={onToggle}>
            <BrandMark tight className="app-rail-mark" style={{ width: 20, height: 20 }} />
            <span className="app-rail-icon">{icon(PanelLeftOpen)}</span>
          </button>
          <button type="button" className="app-icon-btn app-side-collapse" aria-label="Collapse sidebar" aria-keyshortcuts="Control+B Meta+B" title="Collapse sidebar (Ctrl/⌘ B)" onClick={onToggle}>
            {icon(PanelLeftClose)}
          </button>
          <button type="button" className="app-icon-btn app-side-close" aria-label="Close navigation" onClick={() => setDrawer(false)}>
            {icon(X)}
          </button>
        </div>

        <Link
          href="/dashboard#search"
          className="app-nav-item app-new"
          data-tip="Map a repo"
          onClick={(e) => {
            const input = document.querySelector<HTMLInputElement>("#search input");
            if (pathname === "/dashboard" && input) {
              e.preventDefault();
              setDrawer(false);
              input.focus();
            }
          }}
        >
          <span className="app-new-icon">{icon(Plus, 16)}</span>
          <span className="app-nav-label">Map a repo</span>
        </Link>

        <nav className="app-nav" aria-label="Main">
          <ul>
            {NAV.map((item) => (
              <li key={item.label}>
                <NavLink item={item} current={item.href === pathname} />
              </li>
            ))}
          </ul>

          <div className="app-recents">
            <p className="app-nav-title" id="app-recents-title">
              Recents
            </p>
            {recent.length === 0 ? (
              <p className="app-recents-empty">Maps you open show up here.</p>
            ) : (
              <ul aria-labelledby="app-recents-title">
                {recent.slice(0, 10).map((m) => (
                  <li key={`${m.owner}/${m.repo}`}>
                    <Link href={`/${m.owner}/${m.repo}`} className="app-recent" title={`${m.owner}/${m.repo} · viewed ${absoluteTime(m.at)}`}>
                      <span className="app-recent-owner">{m.owner}/</span>
                      <span className="app-recent-repo">{m.repo}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </nav>

        <div className="app-side-foot">
          {profile ? <UserMenu profile={profile} /> : <SignedOutFoot />}
        </div>
      </aside>
    </>
  );
}

/** Signed out: Sign in, and a gear for the settings that work without an account (Appearance). */
function SignedOutFoot() {
  const pathname = usePathname();
  const openSettings = useAccountDialog();
  return (
    <div className="app-signin-row">
      <Link href={`/login?callbackUrl=${encodeURIComponent(pathname || "/dashboard")}`} className="app-nav-item app-signin" data-tip="Sign in">
        {icon(LogIn)}
        <span className="app-nav-label">Sign in</span>
      </Link>
      <button type="button" className="app-icon-btn" aria-label="Settings" data-tip="Settings" onClick={() => openSettings("appearance")}>
        {icon(Settings)}
      </button>
    </div>
  );
}

type MenuEntry = { id: string; label: string; icon: LucideIcon; run: () => void; danger?: boolean } | { id: string; separator: true };

/** The account button at the foot of the sidebar and its menu, which opens upward. */
function UserMenu({ profile }: { profile: AccountProfile | null }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const openSettings = useAccountDialog();
  const name = profile?.name ?? profile?.login ?? "Account";

  const close = useCallback((refocus = true) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLElement>("[role='menuitem']")?.focus();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) close(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open, close]);

  const go = (href: string) => () => {
    window.location.href = href;
  };
  const entries: MenuEntry[] = [
    { id: "profile", label: "Profile", icon: UserRound, run: () => openSettings("profile") },
    { id: "settings", label: "Settings", icon: Settings, run: () => openSettings("appearance") },
    { id: "sep-1", separator: true },
    { id: "docs", label: "Docs", icon: BookOpen, run: go("/-/docs") },
    { id: "status", label: "Status", icon: Activity, run: go("/-/status") },
    { id: "sep-2", separator: true },
    { id: "signout", label: "Sign out", icon: LogOut, run: () => void signOut({ callbackUrl: "/" }), danger: true },
  ];

  const onMenuKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const items = [...(menu.current?.querySelectorAll<HTMLElement>("[role='menuitem']") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const focus = (i: number) => items[(i + items.length) % items.length]?.focus();
    const target: Record<string, number> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 };
    if (e.key in target) {
      e.preventDefault();
      focus(target[e.key]!);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Tab") {
      close(false);
    }
  };

  return (
    <div className="app-user-wrap">
      {open && (
        <div ref={menu} role="menu" aria-label={`Account menu for ${name}`} className="app-menu" onKeyDown={onMenuKey}>
          <div className="app-menu-head">
            <span className="app-menu-name">{name}</span>
            <span className="app-menu-sub">{profile?.email ?? (profile ? `@${profile.login}` : "")}</span>
          </div>
          {entries.map((entry) =>
            "separator" in entry ? (
              <div key={entry.id} role="separator" className="app-menu-sep" />
            ) : (
              <button
                key={entry.id}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={`app-menu-item${entry.danger ? " is-danger" : ""}`}
                onClick={() => {
                  close(false);
                  entry.run();
                }}
              >
                {icon(entry.icon, 16)}
                {entry.label}
                {entry.id === "settings" && (
                  <kbd className="app-menu-kbd" aria-hidden="true">
                    Ctrl/⌘ ,
                  </kbd>
                )}
              </button>
            ),
          )}
        </div>
      )}
      <button
        ref={button}
        type="button"
        className="app-user"
        aria-haspopup="menu"
        aria-expanded={open}
        data-tip={name}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {profile?.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, tiny and already sized.
          <img src={avatarUrl(profile.image, 64)} alt="" width={28} height={28} className="app-avatar" />
        ) : (
          <span className="app-avatar app-avatar-fallback" aria-hidden="true">
            {name.slice(0, 1).toUpperCase()}
          </span>
        )}
        <span className="app-user-text">
          <span className="app-user-name">{name}</span>
          <span className="app-user-login">{profile ? `@${profile.login}` : ""}</span>
        </span>
        <span className="app-user-chev">{icon(ChevronsUpDown, 16)}</span>
      </button>
    </div>
  );
}
