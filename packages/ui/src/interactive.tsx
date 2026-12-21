"use client";

/**
 * Interactive primitives (02 §8). Built on native platform behaviour where it exists:
 * `<dialog>` for focus trapping and Escape, the Popover API for light dismiss.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { parseGitHubRepository } from "@repomind/github";
import { cx, truncatePath } from "./primitives";

/* ── Input ─────────────────────────────────────────── */

export function Input({ className, invalid, ...rest }: InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }) {
  return <input className={cx("rm-input", className)} aria-invalid={invalid || undefined} {...rest} />;
}

/**
 * Accepts a full GitHub URL or `owner/repo`, normalizes on paste, submits on Enter (02 §8).
 * Calls `onSubmit` with the parsed repository, or `onInvalid` when it can't be parsed.
 */
export function RepoUrlInput({
  onSubmit,
  onInvalid,
  label = "GitHub repository",
  defaultValue = "",
  autoFocus,
}: {
  onSubmit: (repo: { owner: string; repo: string }) => void;
  onInvalid?: (value: string) => void;
  label?: string;
  defaultValue?: string;
  autoFocus?: boolean;
}) {
  const [value, setValue] = useState(defaultValue);
  const [invalid, setInvalid] = useState(false);
  const id = useId();
  const submit = (raw: string) => {
    const parsed = parseGitHubRepository(raw);
    if (!parsed) {
      setInvalid(true);
      onInvalid?.(raw);
      return;
    }
    setInvalid(false);
    onSubmit({ owner: parsed.owner, repo: parsed.repo });
  };
  return (
    <form
      className={cx("rm-repo-input", invalid && "is-invalid")}
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        submit(value);
      }}
    >
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <span className="rm-repo-prefix" aria-hidden="true">
        github.com/
      </span>
      <input
        id={id}
        value={value}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
        placeholder="owner/repo"
        aria-invalid={invalid || undefined}
        onChange={(e) => {
          setValue(e.target.value);
          setInvalid(false);
        }}
        onPaste={(e) => {
          const parsed = parseGitHubRepository(e.clipboardData.getData("text"));
          if (parsed) {
            e.preventDefault();
            setValue(`${parsed.owner}/${parsed.repo}`);
          }
        }}
      />
      <button type="submit" className="rm-btn rm-btn-primary rm-btn-sm">
        Map it
      </button>
    </form>
  );
}

/* ── Tabs: underline style, arrow keys move between tabs ── */

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: readonly { id: T; label: ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent, i: number) => {
    const delta = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    const next = e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : delta ? (i + delta + tabs.length) % tabs.length : -1;
    if (next < 0) return;
    e.preventDefault();
    onChange(tabs[next]!.id);
    refs.current[next]?.focus();
  };
  return (
    <div className="rm-tabs" role="tablist" aria-label={label}>
      {tabs.map((t, i) => (
        <button
          key={t.id}
          ref={(el) => {
            refs.current[i] = el;
          }}
          role="tab"
          type="button"
          aria-selected={t.id === value}
          tabIndex={t.id === value ? 0 : -1}
          className="rm-tab"
          onClick={() => onChange(t.id)}
          onKeyDown={(e) => onKey(e, i)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/* ── Floating layer helpers (Popover API) ── */

/** hidePopover throws on an already-closed popover and is missing in old browsers. */
function hide(el: HTMLElement | null) {
  try {
    el?.hidePopover?.();
  } catch {
    /* already closed */
  }
}

function place(anchor: HTMLElement, layer: HTMLElement, side: "top" | "bottom" = "bottom") {
  const a = anchor.getBoundingClientRect();
  const l = layer.getBoundingClientRect();
  const top = side === "top" ? a.top - l.height - 6 : a.bottom + 6;
  const left = Math.min(Math.max(8, a.left + a.width / 2 - l.width / 2), window.innerWidth - l.width - 8);
  layer.style.top = `${Math.max(8, top)}px`;
  layer.style.left = `${left}px`;
}

/** 400 ms delay, caption text. Never the only copy of important information. */
export function Tooltip({ content, children }: { content: ReactNode; children: ReactNode }) {
  const id = useId();
  const anchor = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const show = (delay: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const el = tip.current;
      if (!el || !anchor.current) return;
      el.showPopover?.();
      place(anchor.current, el, "top");
    }, delay);
  };
  const close = () => {
    clearTimeout(timer.current);
    hide(tip.current);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <span
      ref={anchor}
      className="rm-tooltip-anchor"
      aria-describedby={id}
      onPointerEnter={() => show(400)}
      onPointerLeave={close}
      onFocus={() => show(0)}
      onBlur={close}
      onKeyDown={(e) => e.key === "Escape" && close()}
    >
      {children}
      <span ref={tip} id={id} role="tooltip" popover="manual" className="rm-tooltip">
        {content}
      </span>
    </span>
  );
}

/** Click to open; closes on Escape and on outside click (Popover API light dismiss). */
export function Popover({ trigger, children, label }: { trigger: ReactNode; children: ReactNode; label: string }) {
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = layer.current;
    if (!el) return;
    const onToggle = (e: Event) => {
      if ((e as ToggleEvent).newState === "open" && btn.current) place(btn.current, el);
    };
    el.addEventListener("toggle", onToggle);
    return () => el.removeEventListener("toggle", onToggle);
  }, []);
  return (
    <>
      <button ref={btn} type="button" className="rm-btn rm-btn-secondary rm-btn-sm" popoverTarget={id} aria-label={label}>
        {trigger}
      </button>
      <div ref={layer} id={id} popover="auto" className="rm-popover">
        {children}
      </div>
    </>
  );
}

export interface MenuItem {
  id: string;
  label: ReactNode;
  onSelect: () => void;
  danger?: boolean;
}

/** Menu button pattern: arrows, Home/End, Enter, Escape returns focus to the trigger. */
export function DropdownMenu({ trigger, items, label }: { trigger: ReactNode; items: MenuItem[]; label: string }) {
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const itemsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const el = menu.current;
    if (!el) return;
    const onToggle = (e: Event) => {
      const isOpen = (e as ToggleEvent).newState === "open";
      setOpen(isOpen);
      if (isOpen && btn.current) {
        place(btn.current, el);
        requestAnimationFrame(() => itemsRef.current[0]?.focus());
      }
    };
    el.addEventListener("toggle", onToggle);
    return () => el.removeEventListener("toggle", onToggle);
  }, []);

  const close = () => {
    hide(menu.current);
    btn.current?.focus();
  };
  const onKey = (e: KeyboardEvent, i: number) => {
    const n = items.length;
    const next = { ArrowDown: (i + 1) % n, ArrowUp: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
    if (next !== undefined) {
      e.preventDefault();
      itemsRef.current[next]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    }
  };

  return (
    <>
      <button ref={btn} type="button" className="rm-btn rm-btn-ghost rm-btn-sm" popoverTarget={id} aria-haspopup="menu" aria-expanded={open} aria-label={label}>
        {trigger}
      </button>
      <div ref={menu} id={id} popover="auto" role="menu" aria-label={label} className="rm-popover rm-menu">
        {items.map((it, i) => (
          <button
            key={it.id}
            ref={(el) => {
              itemsRef.current[i] = el;
            }}
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={cx("rm-menu-item", it.danger && "is-danger")}
            onKeyDown={(e) => onKey(e, i)}
            onClick={() => {
              it.onSelect();
              close();
            }}
          >
            {it.label}
          </button>
        ))}
      </div>
    </>
  );
}

/* ── Dialog: native modal, so focus is trapped and Escape closes ── */

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal?.();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="rm-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
      onKeyDown={(e) => {
        // A native modal still lets Tab escape to the browser chrome: cycle within the dialog.
        if (e.key !== "Tab" || !ref.current) return;
        const focusable = [...ref.current.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), a[href], [tabindex]:not([tabindex='-1'])")];
        if (focusable.length === 0) return;
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }}
    >
      <h2 id={titleId} className="rm-dialog-title">
        {title}
      </h2>
      <div className="rm-dialog-body">{children}</div>
      {footer && <div className="rm-dialog-footer">{footer}</div>}
    </dialog>
  );
}

/** A destructive confirm that needs the exact phrase typed first (account deletion). */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  phrase,
  children,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: ReactNode;
  phrase: string;
  children?: ReactNode;
  busy?: boolean;
}) {
  const [typed, setTyped] = useState("");
  return (
    <Dialog
      open={open}
      onClose={() => {
        setTyped("");
        onClose();
      }}
      title={title}
      footer={
        <>
          <button type="button" className="rm-btn rm-btn-secondary rm-btn-md" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="rm-btn rm-btn-danger rm-btn-md" disabled={typed !== phrase || busy} aria-busy={busy || undefined} onClick={onConfirm}>
            Delete
          </button>
        </>
      }
    >
      {children}
      <label className="rm-field">
        <span>
          Type <code>{phrase}</code> to confirm
        </span>
        <input className="rm-input" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </label>
    </Dialog>
  );
}

/* ── Toast: bottom right, 4 s, at most 3, errors stay until dismissed ── */

interface ToastItem {
  id: number;
  message: ReactNode;
  tone: "neutral" | "success" | "danger";
}
const ToastContext = createContext<(message: ReactNode, tone?: ToastItem["tone"]) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const dismiss = useCallback((id: number) => setItems((xs) => xs.filter((t) => t.id !== id)), []);
  const push = useCallback(
    (message: ReactNode, tone: ToastItem["tone"] = "neutral") => {
      const id = ++seq.current;
      setItems((xs) => [...xs, { id, message, tone }].slice(-3));
      if (tone !== "danger") setTimeout(() => dismiss(id), 4000);
    },
    [dismiss],
  );
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="rm-toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cx("rm-toast", `rm-tone-${t.tone}`)}>
            <span>{t.message}</span>
            <button type="button" className="rm-toast-close" aria-label="Dismiss" onClick={() => dismiss(t.id)}>
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

/* ── Sheet: a side panel on desktop, a bottom sheet with three snap points on phones ── */

const SNAPS = [0.25, 0.55, 0.9] as const;

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode }) {
  const [snap, setSnap] = useState(1);
  const titleId = useId();
  const drag = useRef<{ y: number; snap: number } | null>(null);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <aside className="rm-sheet" aria-labelledby={titleId} style={{ "--rm-sheet-h": `${SNAPS[snap]! * 100}dvh` } as React.CSSProperties}>
      <div
        className="rm-sheet-handle"
        role="slider"
        tabIndex={0}
        aria-label="Resize panel"
        aria-valuemin={0}
        aria-valuemax={2}
        aria-valuenow={snap}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp") setSnap((s) => Math.min(2, s + 1));
          if (e.key === "ArrowDown") setSnap((s) => Math.max(0, s - 1));
        }}
        onPointerDown={(e) => {
          drag.current = { y: e.clientY, snap };
          (e.target as Element).setPointerCapture(e.pointerId);
        }}
        onPointerUp={(e) => {
          if (!drag.current) return;
          const dy = drag.current.y - e.clientY;
          const steps = Math.round(dy / (window.innerHeight * 0.25));
          setSnap(Math.min(2, Math.max(0, drag.current.snap + steps)));
          drag.current = null;
        }}
      />
      <header className="rm-sheet-head">
        <h2 id={titleId}>{title}</h2>
        <button type="button" className="rm-btn rm-btn-ghost rm-btn-sm" aria-label="Close panel" onClick={onClose}>
          ×
        </button>
      </header>
      <div className="rm-sheet-body">{children}</div>
    </aside>
  );
}

/* ── Path: middle-truncated mono text, full path in a tooltip, copy on click ── */

export function Path({ path, max = 40 }: { path: string; max?: number }) {
  const [copied, setCopied] = useState(false);
  return (
    <Tooltip content={copied ? "Copied" : path}>
      <button
        type="button"
        className="rm-path"
        aria-label={`Copy path ${path}`}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(path);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          } catch {
            /* clipboard blocked */
          }
        }}
      >
        {truncatePath(path, max)}
      </button>
    </Tooltip>
  );
}

/* ── Command list: the body of the command palette (arrows + Enter, key hints) ── */

export interface Command {
  id: string;
  label: string;
  hint?: string;
  group?: string;
  run: () => void;
}

export function CommandList({ commands, placeholder = "Search files and commands…", onDone }: { commands: Command[]; placeholder?: string; onDone?: () => void }) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (q ? commands.filter((c) => c.label.toLowerCase().includes(q)) : commands).slice(0, 50);
  }, [commands, query]);
  const current = Math.min(active, Math.max(0, results.length - 1));
  const run = (c: Command | undefined) => {
    if (!c) return;
    c.run();
    onDone?.();
  };
  return (
    <div className="rm-command">
      <input
        className="rm-input rm-command-input"
        role="combobox"
        aria-expanded="true"
        aria-controls={listId}
        aria-activedescendant={results[current] ? `${listId}-${results[current]!.id}` : undefined}
        aria-label={placeholder}
        placeholder={placeholder}
        value={query}
        autoFocus
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((current + 1) % Math.max(1, results.length));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((current - 1 + results.length) % Math.max(1, results.length));
          } else if (e.key === "Enter") {
            e.preventDefault();
            run(results[current]);
          }
        }}
      />
      <ul id={listId} role="listbox" className="rm-command-list" aria-label="Results">
        {results.length === 0 && <li className="rm-command-empty">No matches</li>}
        {results.map((c, i) => (
          <li
            key={c.id}
            id={`${listId}-${c.id}`}
            role="option"
            aria-selected={i === current}
            className="rm-command-item"
            onPointerMove={() => setActive(i)}
            onClick={() => run(c)}
          >
            <span>{c.label}</span>
            {c.hint && <kbd className="rm-kbd">{c.hint}</kbd>}
          </li>
        ))}
      </ul>
    </div>
  );
}
