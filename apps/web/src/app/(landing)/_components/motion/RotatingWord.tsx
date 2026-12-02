"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Cycles through words: the old one lifts out, the new one rises in, and the slot's width
 * eases to fit, so the centred line re-balances smoothly instead of jumping.
 */
export function RotatingWord({ words, interval = 2600 }: { words: string[]; interval?: number }) {
  const [i, setI] = useState(0);
  const [width, setWidth] = useState<number>();
  const refs = useRef<(HTMLSpanElement | null)[]>([]);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setI((n) => (n + 1) % words.length), interval);
    return () => clearInterval(t);
  }, [words.length, interval]);

  useIsoLayoutEffect(() => {
    const measure = () => setWidth(refs.current[i]?.offsetWidth);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [i]);

  const prev = (i - 1 + words.length) % words.length;
  return (
    <span className="lx-rotate" style={width ? { width } : undefined}>
      <span className="sr-only">{words[0]}</span>
      {words.map((w, n) => (
        <span
          key={w}
          ref={(el) => {
            refs.current[n] = el;
          }}
          aria-hidden="true"
          className={n === i ? "is-in" : n === prev ? "is-out" : undefined}
        >
          {w}
        </span>
      ))}
    </span>
  );
}
