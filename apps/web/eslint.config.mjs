import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import repomindNext from "@repomind/config/eslint/next";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  ...repomindNext,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "playwright-report/**", "test-results/**"]),
]);
