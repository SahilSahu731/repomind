/** Constants the server layout and the client shell share. Plain module: no "use client". */

/** Remembers whether the sidebar is collapsed, so the server renders the first paint right. */
export const SIDEBAR_COOKIE = "rm-sidebar";

/** Settings dialog sections. */
export const ACCOUNT_TABS = ["profile", "appearance", "account"] as const;
export type AccountTab = (typeof ACCOUNT_TABS)[number];

export function parseAccountTab(v: string | null | undefined): AccountTab | null {
  return (ACCOUNT_TABS as readonly string[]).includes(v ?? "") ? (v as AccountTab) : null;
}
