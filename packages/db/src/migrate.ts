import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { createDb } from "./client";

export const MIGRATIONS_FOLDER = fileURLToPath(new URL("../migrations", import.meta.url));

/** Applies pending migrations over a direct (session) connection. Safe to run repeatedly. */
export async function runMigrations(url: string): Promise<void> {
  const handle = createDb({ url, mode: "direct", max: 1, applicationName: "repomind-migrate" });
  try {
    await migrate(handle.db, { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await handle.close();
  }
}
