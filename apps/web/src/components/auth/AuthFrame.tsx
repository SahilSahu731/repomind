import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { ArrowsClockwise, Graph, ShieldCheck, TerminalWindow } from "@phosphor-icons/react/dist/ssr";
import { BlockField } from "@/components/blocks/art";
import { Logo } from "@/components/site/Logo";

const PERKS = [
  "Your maps and recent repositories on a dashboard",
  "Private repositories through the GitHub App, only the ones you pick",
];

const PROOF = [
  {
    I: ShieldCheck,
    hue: "pf-mint",
    t: "0 problems",
    m: "session report · claude-code",
    pos: { top: "12%", left: "8%" },
    delay: "0s",
  },
  {
    I: ArrowsClockwise,
    hue: "pf-gold",
    t: "Cycle resolved",
    m: "lib/fx.ts · 2 imports",
    pos: { top: "46%", right: "7%" },
    delay: "-2.4s",
  },
  {
    I: Graph,
    hue: "pf-azure",
    t: "1,284 files mapped",
    m: "4,410 imports · 0 cycles",
    pos: { bottom: "11%", left: "14%" },
    delay: "-4.6s",
  },
] as const;

const at = (n: number) => ({ "--i": n }) as CSSProperties;

/**
 * Sign-in, split screen: the form on the left (logo, welcome, one line of value, the one action),
 * a field of blocks radiating from the logo on the right with a few floating proof cards. On
 * phones only the form shows.
 */
export function AuthFrame({
  title,
  subtitle,
  children,
}: {
  title: ReactNode;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <main id="auth-content" className="pf-auth">
      <section className="pf-auth-form">
        <Link href="/" className="pf-auth-logo" aria-label="RepoMind home">
          <Logo size={22} />
        </Link>
        <div className="pf-auth-center">
          <p className="pf-context pf-in">Sign in</p>
          <h1 className="pf-h1 pf-in" style={at(1)}>
            {title}
          </h1>
          <p className="pf-lede pf-in" style={at(2)}>
            {subtitle}
          </p>
          <div className="pf-auth-action pf-in" style={at(3)}>
            {children}
          </div>
          <ul className="pf-auth-perks pf-in" style={at(4)}>
            {PERKS.map((p) => (
              <li key={p} className="pf-status pf-mint">
                <span>{p}</span>
              </li>
            ))}
          </ul>
          <div className="pf-nest pf-auth-cli pf-in" style={at(5)}>
            <span className="pf-gem pf-gem-sm pf-azure" aria-hidden>
              <TerminalWindow size={18} weight="duotone" />
            </span>
            <p>
              Using the CLI or MCP server? No account needed.{" "}
              <Link href="/-/docs/coding-agents" className="pf-link">
                Set it up in two minutes
              </Link>
              .
            </p>
          </div>
        </div>
        <p className="pf-auth-fine">
          By continuing, you agree to the{" "}
          <Link href="/-/terms" className="pf-link">
            Terms
          </Link>{" "}
          and acknowledge the{" "}
          <Link href="/-/privacy" className="pf-link">
            Privacy Policy
          </Link>
          .{" "}
          <Link href="/" className="pf-link">
            Back to RepoMind
          </Link>
        </p>
      </section>

      <aside className="pf-auth-art" aria-hidden="true">
        <BlockField size={720} />
        {PROOF.map((p) => (
          <div key={p.t} className="pf-proof pf-float-y" style={{ ...p.pos, animationDelay: p.delay }}>
            <span className={`pf-gem pf-gem-sm ${p.hue}`}>
              <p.I size={18} weight="duotone" />
            </span>
            <div>
              <b>{p.t}</b>
              <span>{p.m}</span>
            </div>
          </div>
        ))}
      </aside>
    </main>
  );
}
