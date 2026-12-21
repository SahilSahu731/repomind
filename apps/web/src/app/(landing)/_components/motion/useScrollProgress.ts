"use client";

import { useEffect, type RefObject } from "react";

/**
 * Writes how far `ref` has travelled through the viewport into a CSS variable on it:
 * 0 when its top meets the bottom of the screen, 1 after `span` viewport heights.
 * Styles do the rest, so React never re-renders on scroll.
 */
export function useScrollProgress(ref: RefObject<HTMLElement | null>, name: string, span = 0.9, offset = 0) {
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const vh = window.innerHeight;
      const top = el.getBoundingClientRect().top;
      const p = Math.min(1, Math.max(0, (vh * (1 - offset) - top) / (vh * span)));
      el.style.setProperty(name, p.toFixed(4));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [ref, name, span, offset]);
}
