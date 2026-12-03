import type { Metadata } from "next";
import Link from "next/link";
import { AccountMenu } from "@/components/AccountMenu";
import { Logo } from "@/components/site/Logo";
import { AccountNav } from "./AccountNav";
import "./account.css";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Account pages (RM-0703–0705). The proxy and `requireUser()` both guard them. */
export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="acct-root">
      <header className="acct-head">
        <div className="acct-head-in">
          <Link href="/" className="acct-brand" aria-label="RepoMind home">
            <Logo size={22} />
          </Link>
          <AccountNav />
          <Link href="/#search" className="acct-cta">
            Map a repo
          </Link>
          <AccountMenu />
        </div>
      </header>
      <main className="acct-main">{children}</main>
    </div>
  );
}
