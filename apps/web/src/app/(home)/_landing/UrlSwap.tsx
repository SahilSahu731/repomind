"use client";

import { useEffect, useState } from "react";

const REPOS = ["vercel/next.js", "facebook/react", "sindresorhus/ky", "withastro/astro"];

/** Types out the github.com → RepoMind swap on a loop. Static when reduced motion is preferred. */
export function UrlSwap({ host }: { host: string }) {
  const [i, setI] = useState(0);
  const [swapped, setSwapped] = useState(false);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => {
      setSwapped((s) => {
        if (s) setI((n) => (n + 1) % REPOS.length);
        return !s;
      });
    }, 1800);
    return () => clearInterval(t);
  }, []);

  return (
    <p className="pm-swap" aria-label={`Replace github.com with ${host} in any repository URL`}>
      <span className={`pm-swap-host ${swapped ? "is-on" : ""}`}>
        <span className="pm-swap-a">github.com</span>
        <span className="pm-swap-b">{host}</span>
      </span>
      <span className="pm-swap-path">/{REPOS[i]}</span>
    </p>
  );
}
