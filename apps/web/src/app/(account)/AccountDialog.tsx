"use client";

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { signOut } from "next-auth/react";
import { ArrowUpRight, LogOut, Monitor, Moon, Palette, Sun, UserRound, X, type LucideIcon } from "lucide-react";
import { parseTheme, THEME_COOKIE, themeAttribute, type ThemeChoice } from "@repomind/ui";
import { useRecentMaps } from "@/lib/useRecentMaps";
import { ACCOUNT_TABS, parseAccountTab, type AccountTab } from "./shell";
import { DangerZone } from "./settings/SettingsActions";

/** What the dialog shows about the signed-in person. Plain data, so a server layout can pass it. */
export interface AccountProfile {
  name: string | null;
  login: string;
  image: string | null;
  email: string | null;
  /** ISO date the account was created, when the database is reachable. */
  joinedAt: string | null;
}


const TABS: Record<AccountTab, { label: string; icon: LucideIcon }> = {
  profile: { label: "Profile", icon: UserRound },
  appearance: { label: "Appearance", icon: Palette },
  account: { label: "Account", icon: LogOut },
};

const SIGNED_OUT_TABS: readonly AccountTab[] = ["appearance"];

const AccountDialogContext = createContext<(tab?: AccountTab) => void>(() => {});
/** Opens Settings at a tab: `useAccountDialog()("profile")`. */
export const useAccountDialog = () => useContext(AccountDialogContext);

export const avatarUrl = (image: string, px: number) => `${image}${image.includes("?") ? "&" : "?"}s=${px}`;

/**
 * Settings and profile as one modal over whatever page you're on, like Claude's: a tab rail on the
 * left (a row on phones), the panel on the right. `/settings?tab=…` and `?settings=…` open it on load.
 */
export function AccountDialogProvider({ profile, children }: { profile: AccountProfile | null; children: ReactNode }) {
  const [tab, setTab] = useState<AccountTab | null>(null);
  // Signed out, only Appearance applies; any other tab falls back to it.
  const tabs: readonly AccountTab[] = profile ? ACCOUNT_TABS : SIGNED_OUT_TABS;
  const allowed = useCallback((t: AccountTab | null | undefined): AccountTab => (t && tabs.includes(t) ? t : tabs[0]!), [tabs]);
  const open = useCallback((t?: AccountTab) => setTab(allowed(t)), [allowed]);

  // Deep link: ?settings=appearance opens that tab, then the parameter is dropped from the URL. It
  // follows client navigations too (the account menu), not only the first load.
  const wanted = useSearchParams().get("settings");
  useEffect(() => {
    if (wanted === null) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("settings");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    queueMicrotask(() => setTab(allowed(parseAccountTab(wanted))));
  }, [allowed, wanted]);

  // ⌘, / Ctrl+, opens Settings, as in most desktop apps.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ",") {
        e.preventDefault();
        setTab((t) => t ?? allowed(null));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [allowed]);

  return (
    <AccountDialogContext.Provider value={open}>
      {children}
      <AccountDialog tab={tab} tabs={tabs} onTab={setTab} onClose={() => setTab(null)} profile={profile} />
    </AccountDialogContext.Provider>
  );
}

function AccountDialog({
  tab,
  tabs,
  onTab,
  onClose,
  profile,
}: {
  tab: AccountTab | null;
  tabs: readonly AccountTab[];
  onTab: (t: AccountTab) => void;
  onClose: () => void;
  profile: AccountProfile | null;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const tabRefs = useRef<Partial<Record<AccountTab, HTMLButtonElement | null>>>({});
  const open = tab !== null;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal?.();
      tabRefs.current[tab]?.focus();
    }
    if (!open && el.open) el.close();
  }, [open, tab]);

  const moveTab = (from: AccountTab, by: number) => {
    const next = tabs[(tabs.indexOf(from) + by + tabs.length) % tabs.length]!;
    onTab(next);
    tabRefs.current[next]?.focus();
  };

  const current = tab ?? tabs[0]!;
  return (
    <dialog
      ref={ref}
      className="acd"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      onKeyDown={(e) => {
        // A native modal still lets Tab reach the browser chrome: cycle within the dialog instead.
        if (e.key !== "Tab" || !ref.current) return;
        const focusable = [...ref.current.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), a[href], [tabindex='0']")].filter(
          (el) => el.closest("dialog") === ref.current,
        );
        if (focusable.length === 0) return;
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }}
    >
      {open && (
        <div className="acd-frame">
          <div className="acd-rail">
            <h2 id={titleId} className="acd-title">
              Settings
            </h2>
            <div role="tablist" aria-orientation="vertical" aria-label="Settings sections" className="acd-tabs">
              {tabs.map((t) => {
                const { label, icon: TabIcon } = TABS[t];
                const selected = t === current;
                return (
                  <button
                    key={t}
                    ref={(el) => {
                      tabRefs.current[t] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`acd-tab-${t}`}
                    aria-selected={selected}
                    aria-controls={`acd-panel-${t}`}
                    tabIndex={selected ? 0 : -1}
                    className="acd-tab"
                    onClick={() => onTab(t)}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowDown" || e.key === "ArrowRight") {
                        e.preventDefault();
                        moveTab(t, 1);
                      } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
                        e.preventDefault();
                        moveTab(t, -1);
                      }
                    }}
                  >
                    <TabIcon size={16} strokeWidth={1.5} aria-hidden="true" />
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
          <div role="tabpanel" id={`acd-panel-${current}`} aria-labelledby={`acd-tab-${current}`} className="acd-panel">
            {current === "profile" && <ProfilePanel profile={profile} />}
            {current === "appearance" && <AppearancePanel />}
            {current === "account" && <AccountPanel />}
          </div>
          <button type="button" className="app-icon-btn acd-close" aria-label="Close settings" onClick={onClose}>
            <X size={18} strokeWidth={1.5} aria-hidden="true" />
          </button>
        </div>
      )}
    </dialog>
  );
}

function Row({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="acd-row">
      <div className="acd-row-text">
        <span className="acd-row-label">{label}</span>
        {hint && <span className="acd-row-hint">{hint}</span>}
      </div>
      <div className="acd-row-value">{children}</div>
    </div>
  );
}

function ProfilePanel({ profile }: { profile: AccountProfile | null }) {
  const recent = useRecentMaps();
  if (!profile) return <p className="acct-muted">We couldn&apos;t load your profile. Refresh the page to try again.</p>;
  const name = profile.name ?? profile.login;
  const joined = profile.joinedAt ? new Date(profile.joinedAt).toLocaleDateString(undefined, { dateStyle: "long" }) : null;
  return (
    <>
      <h3 className="acd-h">Profile</h3>
      <div className="acd-hero">
        {profile.image ? (
          // eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, already sized.
          <img src={avatarUrl(profile.image, 128)} alt="" width={64} height={64} className="acd-avatar" />
        ) : (
          <span className="acd-avatar app-avatar-fallback" aria-hidden="true">
            {name.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="acd-hero-text">
          <span className="acd-hero-name">{name}</span>
          <a className="acd-hero-login" href={`https://github.com/${profile.login}`} target="_blank" rel="noopener noreferrer">
            github.com/{profile.login}
            <ArrowUpRight size={14} strokeWidth={1.5} aria-hidden="true" />
          </a>
        </div>
      </div>
      <div className="acd-rows">
        <Row label="Name">{profile.name ?? "Not set"}</Row>
        <Row label="GitHub">@{profile.login}</Row>
        <Row label="Email" hint="Only used for account notices.">
          {profile.email ?? "Not shared"}
        </Row>
        {joined && <Row label="Member since">{joined}</Row>}
        <Row label="Maps viewed" hint="In this browser.">
          {recent.length.toLocaleString()}
        </Row>
      </div>
      <p className="acd-note">Your profile comes from GitHub and updates each time you sign in. To change it, edit it on GitHub.</p>
    </>
  );
}

const THEME_OPTIONS: Array<{ id: ThemeChoice; label: string; icon: LucideIcon }> = [
  { id: "system", label: "System", icon: Monitor },
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
];
const noop = () => () => {};
const readThemeCookie = (): ThemeChoice => parseTheme(document.cookie.match(new RegExp(`(?:^|; )${THEME_COOKIE}=([^;]+)`))?.[1]);

function applyTheme(t: ThemeChoice) {
  const attr = themeAttribute(t);
  if (attr) document.documentElement.setAttribute("data-theme", attr);
  else document.documentElement.removeAttribute("data-theme");
  document.cookie = `${THEME_COOKIE}=${t}; path=/; max-age=31536000; samesite=lax`;
}

function AppearancePanel() {
  const stored = useSyncExternalStore(noop, readThemeCookie, () => "system" as ThemeChoice);
  const [chosen, setChosen] = useState<ThemeChoice | null>(null);
  const theme = chosen ?? stored;
  return (
    <>
      <h3 className="acd-h">Appearance</h3>
      <p className="acd-sub">Applies to maps and your account pages in this browser.</p>
      <div role="radiogroup" aria-label="Theme" className="acd-themes">
        {THEME_OPTIONS.map(({ id, label, icon: ThemeIcon }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={theme === id}
            className="acd-theme"
            onClick={() => {
              setChosen(id);
              applyTheme(id);
            }}
          >
            <span className={`acd-swatch acd-swatch-${id}`} aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className="acd-theme-label">
              <ThemeIcon size={14} strokeWidth={1.5} aria-hidden="true" />
              {label}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}

function AccountPanel() {
  return (
    <>
      <h3 className="acd-h">Account</h3>
      <div className="acd-rows">
        <Row label="Sign out" hint="Sign out of RepoMind in this browser.">
          <button type="button" className="rm-btn rm-btn-secondary rm-btn-sm" onClick={() => void signOut({ callbackUrl: "/" })}>
            Sign out
          </button>
        </Row>
      </div>
      <div className="acd-danger">
        <span className="acd-row-label">Delete account</span>
        <p className="acd-row-hint">
          You&apos;re signed out at once and your GitHub tokens are deleted. Everything else tied to your account is removed for good after 30 days.
          Public maps stay, because they belong to their repositories, not to you.
        </p>
        <DangerZone />
      </div>
    </>
  );
}
