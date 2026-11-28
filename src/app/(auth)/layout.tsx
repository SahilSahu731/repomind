import type { Metadata } from "next";
import "./auth.css";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to RepoMind with GitHub to analyze repositories and keep your reports.",
  robots: { index: false, follow: false, nocache: true },
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-root">
      <a href="#auth-content" className="auth-skip">
        Skip to sign in
      </a>
      {children}
    </div>
  );
}
