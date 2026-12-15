import type { Metadata } from "next";
import { cookies } from "next/headers";
import { getOptionalUser } from "@/lib/auth";
import type { AccountProfile } from "./AccountDialog";
import { AppShell } from "./AppSidebar";
import { SIDEBAR_COOKIE } from "./shell";
import "./account.css";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/**
 * Signed-in app pages (RM-0703–0705): a collapsible sidebar, the page, and the Settings dialog.
 * The proxy and each page's `requireUser()` guard them; the layout only reads what the shell shows.
 */
export default async function AccountLayout({ children }: { children: React.ReactNode }) {
  const [jar, user] = await Promise.all([cookies(), getOptionalUser()]);
  const profile: AccountProfile | null = user
    ? { name: user.name, login: user.login, image: user.image, email: user.row?.email ?? null, joinedAt: user.row?.createdAt?.toISOString() ?? null }
    : null;
  return (
    <AppShell initialCollapsed={jar.get(SIDEBAR_COOKIE)?.value === "collapsed"} profile={profile}>
      {children}
    </AppShell>
  );
}
