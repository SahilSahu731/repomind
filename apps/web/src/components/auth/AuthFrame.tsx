import Link from "next/link";
import { BrandMark } from "@/components/BrandMark";

interface AuthFrameProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}

const previewLines = [
  ["Entry point", "app/page.tsx"],
  ["Core service", "lib/catalog.ts"],
  ["Data layer", "lib/db.ts"],
];

export function AuthFrame({ title, subtitle, children }: AuthFrameProps) {
  return (
    <div className="auth-shell">
      <main id="auth-content" className="auth-main">
        <Link href="/" className="auth-brand" aria-label="RepoMind home">
          <BrandMark />
          RepoMind
        </Link>

        <div className="auth-center">
          <h1 className="auth-title">{title}</h1>
          <p className="auth-subtitle">{subtitle}</p>
          <div className="auth-card">{children}</div>
          <p className="auth-fine">
            By continuing, you agree to RepoMind&rsquo;s{" "}
            <Link href="/terms">Terms</Link> and acknowledge the{" "}
            <Link href="/privacy">Privacy Policy</Link>.
          </p>
        </div>
      </main>

      <aside className="auth-visual" aria-hidden="true">
        <div className="auth-visual-inner">
          <p className="auth-visual-quote">
            &ldquo;Where should I start reading?&rdquo;
          </p>
          <div className="auth-preview">
            <div className="auth-preview-head">
              <span className="auth-dot" /> Reading path · northstar-storefront
            </div>
            <ol>
              {previewLines.map(([kind, file], i) => (
                <li key={file} style={{ "--i": i } as React.CSSProperties}>
                  <span className="auth-step">{i + 1}</span>
                  <span>
                    <small>{kind}</small>
                    <code>{file}</code>
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </aside>
    </div>
  );
}
