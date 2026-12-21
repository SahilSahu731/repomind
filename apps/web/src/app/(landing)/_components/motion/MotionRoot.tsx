"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { glowAndMagnet, revealOnScroll, scrollAndPointerVars, sectionWash } from "./effects";

/** Runs before first paint (inline in the layout) so revealed content never flashes. */
export const MOTION_BOOT = `if(!matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.classList.add("lx-motion")`;

/**
 * Wires up the page-wide effects in ./effects. Reveals and the section wash re-scan on every
 * route change; pointer and scroll listeners live for the whole marketing layout.
 */
export function MotionRoot() {
  const pathname = usePathname();

  useEffect(() => {
    const root = document.documentElement;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      root.classList.remove("lx-motion");
      return;
    }
    root.classList.add("lx-motion");
    const stop = [scrollAndPointerVars(), glowAndMagnet()];
    return () => {
      stop.forEach((f) => f());
      root.classList.remove("lx-motion");
    };
  }, []);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const stop = [revealOnScroll(), sectionWash()];
    return () => stop.forEach((f) => f());
  }, [pathname]);

  return null;
}
