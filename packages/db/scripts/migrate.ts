/** `pnpm --filter @repomind/db migrate`: applies migrations to DATABASE_DIRECT_URL (never the pooler). */
import { runMigrations } from "../src/migrate";

const url = process.env.DATABASE_DIRECT_URL;
if (!url) {
  console.error("Set DATABASE_DIRECT_URL (a direct/session connection, not the pooler) to run migrations.");
  process.exit(1);
}
runMigrations(url)
  .then(() => process.stdout.write("Migrations applied.\n"))
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
