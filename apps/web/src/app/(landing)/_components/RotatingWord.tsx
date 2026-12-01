"use client";

import { useEffect, useState } from "react";

/** Cycles through words with a vertical slide, masked top and bottom. */
export function RotatingWord({ words, interval = 2200 }: { words: string[]; interval?: number }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setI((n) => (n + 1) % words.length), interval);
    return () => clearInterval(t);
  }, [words.length, interval]);

  return (
    <span className="lx-rotate" aria-live="off">
      <span className="sr-only">{words[0]}</span>
      {words.map((w, n) => (
        <span key={w} aria-hidden="true" className={n === i ? "is-in" : n === (i - 1 + words.length) % words.length ? "is-out" : ""}>
          {w}
        </span>
      ))}
    </span>
  );
}
