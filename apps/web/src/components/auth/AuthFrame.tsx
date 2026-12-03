import Link from "next/link";
import { Logo } from "@/components/site/Logo";
import { HERO_MAP } from "@/content/landing/heroMap";

/**
 * Sign-in, after nasiko.com: a black showcase panel with a real map on the left, a calm white
 * form on the right. The panel hides on small screens so the form comes first.
 */
export function AuthFrame({ title, subtitle, children }: { title: string; subtitle: string; children: React.ReactNode }) {
  return (
    <main id="auth-content" className="auth-main rm-light">
      <aside className="auth-show" aria-hidden="true">
        <div className="auth-show-dots" />
        <Link href="/" className="auth-show-logo" tabIndex={-1}>
          <Logo size={22} />
        </Link>
        <div className="auth-show-body">
          <p className="auth-eyebrow">Exact, from source</p>
          <p className="auth-show-title">
            See how code is <span>really</span> wired.
          </p>
          <div className="auth-show-card">
            <div className="auth-show-bar">
              <i />
              <i />
              <i />
              <span>
                {HERO_MAP.owner}/{HERO_MAP.repo}
              </span>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element -- real rendered map */}
            <img src="/landing/hero-map-light.svg" alt="" width={720} height={226} />
            <dl>
              <div>
                <dd>{HERO_MAP.files}</dd>
                <dt>files</dt>
              </div>
              <div>
                <dd>{HERO_MAP.imports}</dd>
                <dt>imports</dt>
              </div>
              <div>
                <dd>{HERO_MAP.cycles}</dd>
                <dt>cycles</dt>
              </div>
            </dl>
          </div>
        </div>
        <p className="auth-show-foot">99.95% import agreement on a 20-repository benchmark</p>
      </aside>

      <section className="auth-side">
        <Link href="/" className="auth-brand" aria-label="RepoMind home">
          <Logo size={22} />
        </Link>
        <div className="auth-center">
          <p className="auth-eyebrow">Sign in</p>
          <h1 className="auth-title">{title}</h1>
          <p className="auth-subtitle">{subtitle}</p>
          <div className="auth-card">{children}</div>
          <p className="auth-fine">
            By continuing, you agree to RepoMind&rsquo;s <Link href="/-/terms">Terms</Link> and acknowledge the <Link href="/-/privacy">Privacy Policy</Link>.
          </p>
        </div>
        <p className="auth-back">
          <Link href="/">← Back to repomind</Link>
        </p>
      </section>
    </main>
  );
}
