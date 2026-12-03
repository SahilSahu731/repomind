"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * This app scrolls <body>, not the window (globals.css), so listen in the capture phase,
 * which sees scroll events from any scroller, and read the offset from whichever one moved.
 */
export function listenScroll(fn: () => void): () => void {
  const opts = { capture: true, passive: true } as const;
  window.addEventListener("scroll", fn, opts);
  window.addEventListener("resize", fn);
  return () => {
    window.removeEventListener("scroll", fn, opts);
    window.removeEventListener("resize", fn);
  };
}

export function scrollTop(): number {
  return window.scrollY || document.body.scrollTop || document.documentElement.scrollTop;
}

export function scrollToTop() {
  window.scrollTo({ top: 0, behavior: "smooth" });
  document.body.scrollTo({ top: 0, behavior: "smooth" });
}

/** True once the element has scrolled into view (never flips back). */
export function useInView<T extends Element>(threshold = 0.2) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [seen, threshold]);
  return [ref, seen] as const;
}

/** 0 → 1 as the element scrolls through the viewport. */
export function useScrollProgress<T extends HTMLElement>(start = 0.85, end = 0.25) {
  const ref = useRef<T>(null);
  const [p, setP] = useState(0);
  useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        const r = el.getBoundingClientRect();
        const vh = window.innerHeight;
        const a = vh * start - r.top;
        const total = vh * start - vh * end + r.height;
        setP(Math.min(1, Math.max(0, a / total)));
      });
    };
    on();
    const off = listenScroll(on);
    return () => {
      cancelAnimationFrame(raf);
      off();
    };
  }, [start, end]);
  return [ref, p] as const;
}

export function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const [ref, seen] = useInView<HTMLDivElement>(0.15);
  return (
    <div ref={ref} data-in={seen} className={`hm-reveal ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

/** Counts up from 0 the first time it is seen. */
export function Counter({
  to,
  decimals = 0,
  prefix = "",
  suffix = "",
  duration = 1600,
}: {
  to: number;
  decimals?: number | undefined;
  prefix?: string | undefined;
  suffix?: string | undefined;
  duration?: number | undefined;
}) {
  const [ref, seen] = useInView<HTMLSpanElement>(0.4);
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!seen) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / duration);
      setV(to * (1 - Math.pow(1 - p, 4)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [seen, to, duration]);
  return (
    <span ref={ref} className="tabular-nums">
      {prefix}
      {v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}
      {suffix}
    </span>
  );
}

/** Small mono uppercase label, gold on dark bands, muted on white. */
export function Eyebrow({ children, dark, className = "" }: { children: ReactNode; dark?: boolean | undefined; className?: string }) {
  return <p className={`font-hm-mono text-[11.5px] font-medium tracking-[0.14em] uppercase ${dark ? "text-gold-2" : "text-gold-ink"} ${className}`}>{children}</p>;
}
