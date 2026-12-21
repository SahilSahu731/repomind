"use client";

import { useState, useSyncExternalStore } from "react";
import { parseTheme, THEME_COOKIE, THEMES, type ThemeChoice } from "./theme";

function apply(t: ThemeChoice) {
  const root = document.documentElement;
  if (t === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", t);
  document.cookie = `${THEME_COOKIE}=${t}; path=/; max-age=31536000; samesite=lax`;
}

const LABEL: Record<ThemeChoice, string> = { system: "System", light: "Light", dark: "Dark" };

/** A three-way radio group: System, Light, Dark. */
const noop = () => () => {};
const readCookie = (): ThemeChoice => parseTheme(document.cookie.match(new RegExp(`(?:^|; )${THEME_COOKIE}=([^;]+)`))?.[1]);

export function ThemeToggle({ initial = "system" }: { initial?: ThemeChoice }) {
  const [chosen, setChosen] = useState<ThemeChoice | null>(null);
  const stored = useSyncExternalStore(noop, readCookie, () => initial);
  const theme = chosen ?? stored;
  return (
    <div className="rm-theme-toggle" role="radiogroup" aria-label="Theme">
      {THEMES.map((t) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={theme === t}
          className="rm-theme-option"
          onClick={() => {
            setChosen(t);
            apply(t);
          }}
        >
          {LABEL[t]}
        </button>
      ))}
    </div>
  );
}
