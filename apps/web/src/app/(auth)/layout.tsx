import type { Metadata } from "next";
import "../pf.css";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to RepoMind with GitHub to analyze repositories and keep your reports.",
  robots: { index: false, follow: false, nocache: true },
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="pf-frame">
      <a href="#auth-content" className="pf-skip">
        Skip to sign in
      </a>
      {children}
    </div>
  );
}
