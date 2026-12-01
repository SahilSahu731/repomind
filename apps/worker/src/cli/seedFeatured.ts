/**
 * `pnpm --filter @repomind/worker seed:featured [--no-refresh] [--file seed/featured.json]` (RM-0507):
 * upserts the featured list (ranks), enqueues metadata syncs, then resolves every head and enqueues
 * snapshots at priority 20. Needs DATABASE_DIRECT_URL. Run once after deploy, then weekly via the scheduler.
 */
import { readFile } from "node:fs/promises";
import { createDb } from "@repomind/db";
import { featuredListSchema, refreshFeatured, seedFeatured } from "../jobs/featured";
import { createLogger } from "../log";

const args = process.argv.slice(2);
const fileArg = args.indexOf("--file");
// From source (src/cli) or bundled (dist): seed/ sits at the package root.
const file = fileArg >= 0 ? args[fileArg + 1]! : new URL(import.meta.url.endsWith(".ts") ? "../../seed/featured.json" : "../seed/featured.json", import.meta.url);
const url = process.env.DATABASE_DIRECT_URL;
if (!url) {
  console.error("Set DATABASE_DIRECT_URL.");
  process.exit(1);
}
const log = createLogger({ level: process.env.LOG_LEVEL ?? "info", workerId: "seed" });
const handle = createDb({ url, mode: "direct", max: 4, applicationName: "repomind-seed" });
try {
  const list = featuredListSchema.parse(JSON.parse(await readFile(file, "utf8")));
  const seeded = await seedFeatured({ db: handle.db, log }, list);
  log.info(seeded, "featured list seeded");
  if (!args.includes("--no-refresh")) {
    const refreshed = await refreshFeatured({ db: handle.db, log });
    log.info({ ...refreshed, failed: refreshed.failed.length }, "featured heads checked");
    for (const f of refreshed.failed) log.warn(f, "featured repo needs triage");
  }
} finally {
  await handle.close();
}
