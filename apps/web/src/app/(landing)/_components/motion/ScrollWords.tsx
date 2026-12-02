"use client";

import { useRef } from "react";
import { useScrollProgress } from "./useScrollProgress";

/**
 * A paragraph that lights up word by word as you scroll through it. Each word reads the
 * shared `--sp` progress and its own index; there is no per-word JavaScript.
 */
export function ScrollWords({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useScrollProgress(ref, "--sp", 0.8, 0.15);
  const words = text.split(/\s+/);
  return (
    <p ref={ref} className={className ? `lx-scrollwords ${className}` : "lx-scrollwords"} style={{ "--n": words.length } as React.CSSProperties}>
      {words.map((w, n) => (
        <span key={n} style={{ "--i": n } as React.CSSProperties}>
          {w}{" "}
        </span>
      ))}
    </p>
  );
}
