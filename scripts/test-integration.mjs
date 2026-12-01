#!/usr/bin/env node
// `pnpm test:integration`: runs the Postgres and S3 integration tests (RM-0403).
// Defaults point at `docker compose -f docker-compose.dev.yml up -d`; override with the env vars.
import { spawnSync } from "node:child_process";

const env = {
  ...process.env,
  REPOMIND_INTEGRATION: "1",
  TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgres://repomind:repomind@localhost:5432/postgres",
  TEST_S3_ENDPOINT: process.env.TEST_S3_ENDPOINT ?? "http://localhost:9000",
  TEST_S3_ACCESS_KEY_ID: process.env.TEST_S3_ACCESS_KEY_ID ?? "repomind",
  TEST_S3_SECRET_ACCESS_KEY: process.env.TEST_S3_SECRET_ACCESS_KEY ?? "repomind-dev-secret",
};
const filters = ["@repomind/db", "@repomind/storage", "@repomind/worker"].flatMap((f) => ["--filter", f]);
const result = spawnSync("pnpm", ["turbo", "run", "test", "--force", ...filters, ...process.argv.slice(2)], {
  stdio: "inherit",
  env,
});
process.exit(result.status ?? 1);
