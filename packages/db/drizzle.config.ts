import { defineConfig } from "drizzle-kit";

/** `pnpm --filter @repomind/db generate` writes SQL migrations from src/schema. Review them by hand. */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  casing: "snake_case",
  ...(process.env.DATABASE_DIRECT_URL ? { dbCredentials: { url: process.env.DATABASE_DIRECT_URL } } : {}),
});
