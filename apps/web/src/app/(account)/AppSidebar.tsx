"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { signOut, useSession } from "next-auth/react";
import { Logo } from "@/components/site/Logo";

/** Small 16 px line icons, drawn in `currentColor`. */
function Icon({ d }: { d: ReactNode }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {d}
    </svg>
  );
}

const ICONS = {
  home: <path d="M2.5 7 8 2.5 13.5 7v6a.5.5 0 0 1-.5.5h-3.5V10h-3v3.5H3a.5.5 0 0 1-.5-.5V7Z" />,
  map: (
    <>
      <rect x="2" y="2" width="4.5" height="4.5" rx="1" />
      <rect x="9.5" y="9.5" width="4.5" height="4.5" rx="1" />
      <path d="M6.5 4.25h3a2 2 0 0 1 2 2V9.5" />
    </>
  ),
  explore: (
    <>
      <circle cx="8" cy="8" r="5.75" />
      <path d="m10.5 5.5-1.5 3.5-3.5 1.5 1.5-3.5 3.5-1.5Z" />
    </>
  ),
  repo: (
    <>
      <path d="M3.5 13V3a1 1 0 0 1 1-1h8v9.5h-8a1 1 0 0 0-1 1Zm0 0a1 1 0 0 0 1 1h8" />
      <path d="M6 5h4" />
    </>
  ),
  pr: (
    <>
      <circle cx="4" cy="3.5" r="1.5" />
      <circle cx="4" cy="12.5" r="1.5" />
      <circle cx="12" cy="12.5" r="1.5" />
      <path d="M4 5v6M12 11V6.5a2 2 0 0 0-2-2H7.5m0 0L9 3m-1.5 1.5L9 6" />
    </>
  ),
  docs: (
    <>
      <path d="M4 1.75h5.5L12.5 5v8.75a.5.5 0 0 1-.5.5H4a.5.5 0 0 1-.5-.5v-11.5a.5.5 0 0 1 .5-.5Z" />
      <path d="M9.5 1.75V5h3M6 8.5h4M6 11h4" />
    </>
  ),
  status: <path d="M1.75 8.5h2.5l1.5-4 3 8 1.75-4.5h3.75" />,
  settings: (
    <>
      <circle cx="8" cy="8" r="2" />
      <path d="M8 1.75v1.5M8 12.75v1.5M14.25 8h-1.5M3.25 8h-1.5M12.4 3.6l-1.05 1.05M4.65 11.35 3.6 12.4M12.4 12.4l-1.05-1.05M4.65 4.65 3.6 3.6" />
    </>
  ),
  signout: <path d="M6 2.5H3.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1H6M10.5 11 13.5 8l-3-3M13.5 8H6" />,
  menu: <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />,
  close: <path d="m4 4 8 8M12 4l-8 8" />,
};

type Item = { label: string; icon: keyof typeof ICONS; href?: string; soon?: boolean };

const SECTIONS: Array<{ title?: string; items: Item[] }> = [
  {
    items: [
      { label: "Home", icon: "home", href: "/dashboard" },
      { label: "Map a repo", icon: "map", href: "/dashboard#search" },
      { label: "Explore", icon: "explore", href: "/explore" },
    ],
  },
  {
    title: "Workspace",
    items: [
      { label: "Repositories", icon: "repo", soon: true },
      { label: "Pull requests", icon: "pr", soon: true },
    ],
  },
  {
    title: "Resources",
    items: [
      { label: "Docs", icon: "docs", href: "/-/docs" },
      { label: "Status", icon: "status", href: "/-/status" },
    ],
  },
];

function NavItem({ item, current }: { item: Item; current: boolean }) {
  const body = (
    <>
      <Icon d={ICONS[item.icon]} />
      <span className="app-nav-label">{item.label}</span>
      {item.soon && <span className="app-soon">Soon</span>}
    </>
  );
  if (!item.href || item.soon) {
    return (
      <span className="app-nav-item" aria-disabled="true" title="Coming soon">
        {body}
      </span>
    );
  }
  return (
    <Link href={item.href} className="app-nav-item" aria-current={current ? "page" : undefined}>
      {body}
    </Link>
  );
}

/** The signed-in user at the foot of the sidebar, with a sign-out button. */
function UserRow() {
  const { data, status } = useSession();
  const user = data?.user;
  if (status === "loading" || !user) return <div className="app-user app-user-skeleton" aria-hidden="true" />;
  const name = user.name ?? user.githubUsername ?? "Account";
  return (
    <div className="app-user">
      {user.image ? (
        // eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, tiny and already sized.
        <img src={`${user.image}${user.image.includes("?") ? "&" : "?"}s=64`} alt="" width={28} height={28} className="app-avatar" />
      ) : (
        <span className="app-avatar app-avatar-fallback" aria-hidden="true">
          {name.slice(0, 1).toUpperCase()}
        </span>
      )}
      <span className="app-user-text">
        <span className="app-user-name">{name}</span>
        {user.githubUsername && <span className="app-user-login">@{user.githubUsername}</span>}
      </span>
      <button type="button" className="app-icon-btn" onClick={() => void signOut({ callbackUrl: "/" })} aria-label="Sign out" title="Sign out">
        <Icon d={ICONS.signout} />
      </button>
    </div>
  );
}

/**
 * The app sidebar for signed-in pages: brand, navigation (with "Soon" placeholders for what S10
 * and S15 add), Settings, and the user. A fixed column on wide screens; a drawer on phones.
 */
export function AppSidebar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const panel = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  // Close the drawer when the route changes.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>("a, button")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <header className="app-mobilebar">
        <button
          ref={toggle}
          type="button"
          className="app-icon-btn"
          aria-label="Open navigation"
          aria-expanded={open}
          aria-controls="app-sidebar"
          onClick={() => setOpen(true)}
        >
          <Icon d={ICONS.menu} />
        </button>
        <Link href="/dashboard" aria-label="RepoMind dashboard" className="app-brand">
          <Logo size={20} />
        </Link>
      </header>

      {open && <div className="app-scrim" onClick={() => setOpen(false)} aria-hidden="true" />}

      <aside id="app-sidebar" ref={panel} className="app-side" data-open={open || undefined} aria-label="App">
        <div className="app-side-head">
          <Link href="/dashboard" aria-label="RepoMind dashboard" className="app-brand">
            <Logo size={22} />
          </Link>
          <button type="button" className="app-icon-btn app-side-close" aria-label="Close navigation" onClick={() => setOpen(false)}>
            <Icon d={ICONS.close} />
          </button>
        </div>

        <nav className="app-nav" aria-label="Main">
          {SECTIONS.map((section, i) => (
            <div key={section.title ?? i} className="app-nav-section">
              {section.title && <p className="app-nav-title">{section.title}</p>}
              <ul>
                {section.items.map((item) => (
                  <li key={item.label}>
                    <NavItem item={item} current={item.href === pathname} />
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div className="app-side-foot">
          <NavItem item={{ label: "Settings", icon: "settings", href: "/settings" }} current={pathname === "/settings"} />
          <UserRow />
        </div>
      </aside>
    </>
  );
}
