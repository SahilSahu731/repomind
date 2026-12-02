/**
 * @repomind/ui: design tokens and React primitives (roadmap 02 §8, §15).
 * Import the styles once per app: `@repomind/ui/tokens.css` and `@repomind/ui/ui.css`.
 */
export * from "./primitives";
export * from "./interactive";
export * from "./theme";
export { ThemeToggle } from "./ThemeToggle";

/** Radius and spacing scale as numbers, for canvas and layout code that can't read CSS. */
export const tokens = {
  radius: { xs: "4px", sm: "6px", md: "8px", lg: "12px", xl: "16px", "2xl": "24px" },
  space: { 1: "4px", 2: "8px", 3: "12px", 4: "16px", 6: "24px", 8: "32px" },
  groupCount: 8,
} as const;

export type Tokens = typeof tokens;
