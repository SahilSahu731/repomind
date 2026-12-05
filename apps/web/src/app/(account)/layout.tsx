import type { Metadata } from "next";
import { AppSidebar } from "./AppSidebar";
import "./account.css";

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** Signed-in app pages (RM-0703–0705): a sidebar and the page. The proxy and `requireUser()` both guard them. */
export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="app-root rm-dark-default">
      <AppSidebar />
      <main id="main-content" className="acct-main">
        {children}
      </main>
    </div>
  );
}
