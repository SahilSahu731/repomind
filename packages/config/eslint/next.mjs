import { serverPackage } from "./boundaries.mjs";

/**
 * Additions for the Next.js app on top of `eslint-config-next` (which the app
 * imports itself, so its plugin versions match the installed Next.js).
 */
const next = [
  ...serverPackage,
  {
    rules: {
      "no-console": ["error", { allow: ["warn", "error"] }],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
    },
  },
];

export default next;
