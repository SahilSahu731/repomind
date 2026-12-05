import js from "@eslint/js";
import tseslint from "typescript-eslint";

/** Strict TypeScript lint rules shared by every package (06 §3, §6). */
const base = tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/dist-dev/**",
      "**/.next/**",
      "**/coverage/**",
      "**/.turbo/**",
      "**/node_modules/**",
      "**/test/fixtures/**",
      // tsup writes a temporary bundled config while building; a lint running
      // at the same time must not try to read it.
      "**/*.bundled_*.mjs",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      "no-console": ["error", { allow: ["warn", "error"] }],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", ignoreRestSiblings: true },
      ],
      "@typescript-eslint/ban-ts-comment": ["error", { "ts-expect-error": "allow-with-description" }],
      eqeqeq: ["error", "smart"],
    },
  },
  {
    files: ["**/*.test.{ts,tsx}", "**/test/**", "**/bench/**", "**/scripts/**", "**/e2e/**"],
    rules: { "no-console": "off" },
  },
);

export default base;
