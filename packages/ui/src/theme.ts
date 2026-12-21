/** Theme choice shared by server and client (02 §3). No "use client": safe to import anywhere. */
/** System, Light or Dark (02 §3). Stored in a cookie so the server can render the right theme. */
export type ThemeChoice = "system" | "light" | "dark";
export const THEME_COOKIE = "rm-theme";
export const THEMES: readonly ThemeChoice[] = ["system", "light", "dark"];

export function parseTheme(value: string | undefined | null): ThemeChoice {
  return value === "light" || value === "dark" ? value : "system";
}

/** `data-theme` for <html>: undefined for System, so the media query decides. */
export const themeAttribute = (t: ThemeChoice) => (t === "system" ? undefined : t);

/**
 * Inline <head> script for pages that cannot read the cookie on the server (static pages):
 * applies the stored choice before first paint, so there is no flash.
 */
export const THEME_BOOT_SCRIPT = `(function(){var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(light|dark)/);if(m)document.documentElement.setAttribute("data-theme",m[1]);})()`;

