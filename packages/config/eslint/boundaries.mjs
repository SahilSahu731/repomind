/**
 * Package boundary rules (roadmap 03 §4). Each preset below adds the patterns
 * that apply to it; `browserPackage` is for core, layout, render, ui, viewer.
 */

/** Rules 1 and 5: never import apps, never deep-import another package's source. */
export const sharedRestrictedPatterns = [
  {
    group: [
      "**/apps/*",
      "**/apps/*/**",
      "@repomind/web",
      "@repomind/web/**",
      "@repomind/worker",
      "@repomind/worker/**",
    ],
    message: "Nothing imports from apps/* (03 §4 rule 1).",
  },
  {
    group: ["@repomind/*/src", "@repomind/*/src/**"],
    message: "Import packages through their public entry points, not their src/ (03 §4 rule 5).",
  },
];

/** Rules 2 and 6: browser-safe packages never reach server-only code. */
export const browserRestrictedPatterns = [
  {
    group: [
      "@repomind/db",
      "@repomind/db/**",
      "@repomind/storage",
      "@repomind/storage/**",
      "@repomind/github/server",
      "@repomind/github/server/**",
      "@repomind/live",
      "@repomind/live/**",
    ],
    message: "Browser-safe packages must not import server-only packages (03 §4 rules 2 and 6).",
  },
  {
    group: ["next", "next/**", "server-only"],
    message: "Browser-safe packages must not depend on Next.js or server-only code (03 §4 rule 2).",
  },
];

/** Rule 3: core has no internal dependencies. */
export const coreRestrictedPatterns = [
  {
    // Build-time config is the one exception.
    group: ["@repomind/*", "@repomind/*/**", "!@repomind/core", "!@repomind/config", "!@repomind/config/**"],
    message: "@repomind/core has no internal dependencies (03 §4 rule 3).",
  },
];

/**
 * @param {Array<{group: string[], message: string}>} patterns
 * @param {string[]} [files]
 */
export function restrictImports(patterns, files = ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"]) {
  return {
    files,
    rules: {
      "no-restricted-imports": ["error", { patterns }],
    },
  };
}

/** Preset for a browser-safe package (core, layout, render, ui, viewer). */
export const browserPackage = [restrictImports([...sharedRestrictedPatterns, ...browserRestrictedPatterns])];

/** Preset for @repomind/core. */
export const corePackage = [
  restrictImports([...sharedRestrictedPatterns, ...browserRestrictedPatterns, ...coreRestrictedPatterns]),
];

/** Preset for server-side packages and apps. */
export const serverPackage = [restrictImports(sharedRestrictedPatterns)];
