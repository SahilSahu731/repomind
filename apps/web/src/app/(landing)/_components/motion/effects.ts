"use client";

/**
 * Page-wide motion effects, each driven by a data attribute so server components can opt in
 * without becoming client components. Every effect returns its own cleanup.
 *
 *   data-reveal     fades / rises in once, the first time it is seen
 *   data-scramble   text decodes from random glyphs when revealed
 *   data-wash       the fixed page wash takes this section's colour while it is on screen
 *   data-glow       a soft light follows the pointer along the element's border
 *   data-magnet     leans toward the pointer while hovered
 *
 * It also keeps two sets of CSS variables on <html>: --scroll (0..1 over the first screen)
 * and --px / --py (pointer position, -1..1), for parallax that needs no React state.
 */

type Cleanup = () => void;

const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/<>{}=+*";

export function revealOnScroll(): Cleanup {
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        e.target.classList.add("is-in");
        e.target.querySelectorAll<HTMLElement>("[data-scramble]").forEach(scramble);
        if ((e.target as HTMLElement).dataset.scramble !== undefined) scramble(e.target as HTMLElement);
        io.unobserve(e.target);
      }
    },
    { threshold: 0.12, rootMargin: "0px 0px -6% 0px" },
  );
  document.querySelectorAll("[data-reveal]:not(.is-in)").forEach((el) => io.observe(el));
  return () => io.disconnect();
}

/** Decodes an element's text from noise, left to right. Ends on the exact original text. */
function scramble(el: HTMLElement) {
  if (el.dataset.scrambled) return;
  el.dataset.scrambled = "1";
  const final = el.textContent ?? "";
  const t0 = performance.now();
  const dur = 500 + final.length * 28;
  const tick = (now: number) => {
    const p = Math.min(1, (now - t0) / dur);
    const settled = Math.floor(p * final.length);
    el.textContent = [...final]
      .map((ch, i) => (i < settled || ch === " " ? ch : GLYPHS[Math.floor(Math.random() * GLYPHS.length)]))
      .join("");
    if (p < 1) requestAnimationFrame(tick);
    else el.textContent = final;
  };
  requestAnimationFrame(tick);
}

export function scrollAndPointerVars(): Cleanup {
  const root = document.documentElement;
  let frame = 0;
  let px = 0;
  let py = 0;
  const flush = () => {
    frame = 0;
    root.style.setProperty("--scroll", Math.min(1, window.scrollY / window.innerHeight).toFixed(4));
    root.style.setProperty("--px", px.toFixed(4));
    root.style.setProperty("--py", py.toFixed(4));
  };
  const queue = () => {
    if (!frame) frame = requestAnimationFrame(flush);
  };
  const onPointer = (e: PointerEvent) => {
    px = (e.clientX / window.innerWidth) * 2 - 1;
    py = (e.clientY / window.innerHeight) * 2 - 1;
    queue();
  };
  flush();
  window.addEventListener("scroll", queue, { passive: true });
  window.addEventListener("pointermove", onPointer, { passive: true });
  return () => {
    window.removeEventListener("scroll", queue);
    window.removeEventListener("pointermove", onPointer);
    cancelAnimationFrame(frame);
    for (const v of ["--scroll", "--px", "--py", "--wash"]) root.style.removeProperty(v);
  };
}

const WASH: Record<string, string> = {
  blue: "82 168 255",
  coral: "255 122 80",
  red: "255 97 102",
  amber: "245 181 68",
  violet: "143 155 255",
};

/** The section nearest the middle of the screen tints the whole page, very faintly. */
export function sectionWash(): Cleanup {
  const root = document.documentElement;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const rgb = WASH[(e.target as HTMLElement).dataset.wash ?? ""];
        if (rgb) root.style.setProperty("--wash", rgb);
      }
    },
    { rootMargin: "-45% 0px -45% 0px" },
  );
  document.querySelectorAll("[data-wash]").forEach((el) => io.observe(el));
  return () => io.disconnect();
}

/** Pointer-following border light (styles in effects.css read --gx / --gy). */
export function glowAndMagnet(): Cleanup {
  let magnet: HTMLElement | null = null;
  const onMove = (e: PointerEvent) => {
    const target = e.target as Element | null;
    const glow = target?.closest<HTMLElement>("[data-glow]");
    if (glow) {
      const r = glow.getBoundingClientRect();
      glow.style.setProperty("--gx", `${e.clientX - r.left}px`);
      glow.style.setProperty("--gy", `${e.clientY - r.top}px`);
    }
    const m = target?.closest<HTMLElement>("[data-magnet]") ?? null;
    if (magnet && magnet !== m) magnet.style.translate = "";
    magnet = m;
    if (m) {
      const r = m.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width / 2)) * 0.25;
      const dy = (e.clientY - (r.top + r.height / 2)) * 0.35;
      m.style.translate = `${dx.toFixed(1)}px ${dy.toFixed(1)}px`;
    }
  };
  const onLeave = () => {
    if (magnet) magnet.style.translate = "";
    magnet = null;
  };
  window.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("pointerleave", onLeave);
  return () => {
    window.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerleave", onLeave);
  };
}
