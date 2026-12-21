/**
 * Stateless primitives (02 §8). Safe in Server Components: no hooks, no browser APIs.
 * Every class is prefixed `rm-`; styles live in ui.css.
 */
import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

export type ButtonVariant = "primary" | "secondary" | "ghost" | "accent" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export function buttonClass(variant: ButtonVariant = "secondary", size: ButtonSize = "md", extra?: string) {
  return cx("rm-btn", `rm-btn-${variant}`, `rm-btn-${size}`, extra);
}

/** Loading keeps the width, shows a spinner, and sets aria-busy. */
export function Button({ variant, size, loading, disabled, className, children, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClass(variant, size, cx(loading && "is-loading", className))}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      <span className="rm-btn-label">{children}</span>
      {loading && <Spinner />}
    </button>
  );
}

export function Spinner({ label }: { label?: string }) {
  return <span className="rm-spinner" role={label ? "status" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

export type Tone = "neutral" | "accent" | "success" | "warning" | "danger";

export function Badge({ tone = "neutral", className, ...rest }: HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span className={cx("rm-badge", `rm-tone-${tone}`, className)} {...rest} />;
}

export function Card({ className, interactive, ...rest }: HTMLAttributes<HTMLDivElement> & { interactive?: boolean }) {
  return <div className={cx("rm-card", interactive && "is-link", className)} {...rest} />;
}

export function Kbd({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return <kbd className={cx("rm-kbd", className)} {...rest} />;
}

export function Stat({ value, label, className }: { value: ReactNode; label: ReactNode; className?: string }) {
  return (
    <div className={cx("rm-stat", className)}>
      <span className="rm-stat-value">{value}</span>
      <span className="rm-stat-label">{label}</span>
    </div>
  );
}

export function EmptyState({ icon, children, action }: { icon?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="rm-empty">
      {icon && <span className="rm-empty-icon" aria-hidden="true">{icon}</span>}
      <p>{children}</p>
      {action}
    </div>
  );
}

/** What happened, what to do, and the error code in muted caption (02 §8). */
export function ErrorState({ title, action, code, children }: { title: ReactNode; action?: ReactNode; code?: string; children?: ReactNode }) {
  return (
    <div className="rm-error" role="alert">
      <p className="rm-error-title">{title}</p>
      {children && <div className="rm-error-body">{children}</div>}
      {action}
      {code && <p className="rm-error-code">Error code: {code}</p>}
    </div>
  );
}

export function Skeleton({ width, height = 16, className }: { width?: number | string; height?: number | string; className?: string }) {
  return <span className={cx("rm-skeleton", className)} style={{ width, height }} aria-hidden="true" />;
}

export function Banner({ tone = "neutral", children, action }: { tone?: "neutral" | "warning" | "info"; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={cx("rm-banner", `rm-banner-${tone}`)} role="status">
      <span>{children}</span>
      {action}
    </div>
  );
}

export type StepStatus = "pending" | "running" | "done" | "failed";
export interface Step {
  id: string;
  label: ReactNode;
  status: StepStatus;
  detail?: ReactNode;
}

/** The analysis checklist (02 §10.4). */
export function ProgressSteps({ steps, label = "Analysis progress" }: { steps: Step[]; label?: string }) {
  return (
    <ol className="rm-steps" aria-label={label}>
      {steps.map((s) => (
        <li key={s.id} className={cx("rm-step", `is-${s.status}`)} aria-current={s.status === "running" ? "step" : undefined}>
          <span className="rm-step-icon" aria-hidden="true">
            {s.status === "done" ? "✓" : s.status === "failed" ? "✕" : s.status === "running" ? <Spinner /> : "○"}
          </span>
          <span className="rm-step-label">{s.label}</span>
          {s.detail && <span className="rm-step-detail">{s.detail}</span>}
          <span className="sr-only">{s.status}</span>
        </li>
      ))}
    </ol>
  );
}

export function Panel({ className, ...rest }: HTMLAttributes<HTMLElement>) {
  return <aside className={cx("rm-panel", className)} {...rest} />;
}

/** `src/…/auth/session.ts`: keeps the start and the file name. */
export function truncatePath(path: string, max = 40): string {
  if (path.length <= max) return path;
  const parts = path.split("/");
  const file = parts.pop() ?? "";
  const first = parts[0] ?? "";
  const short = `${first}/…/${file}`;
  return short.length <= max ? short : `…${path.slice(-(max - 1))}`;
}
