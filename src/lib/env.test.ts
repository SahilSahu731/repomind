import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import test from "node:test";

const example = parseEnv(readFileSync(".env.example", "utf8"));

function loadExample(overrides: Record<string, string> = {}) {
  return spawnSync(process.execPath, ["--import", "tsx", "-e", "require('./src/lib/env')"], {
    env: { NODE_ENV: "development", PATH: process.env.PATH, ...example, ...overrides },
    encoding: "utf8",
  });
}

test("the shipped development configuration accepts empty optional integrations", () => {
  const result = loadExample();
  assert.equal(result.status, 0, result.stderr);
});

test("the production server enforces storage and worker settings after a local build", () => {
  const build = loadExample({ NODE_ENV: "production", NEXT_PHASE: "phase-production-build" });
  assert.equal(build.status, 0, build.stderr);
  const server = loadExample({ NODE_ENV: "production" });
  assert.equal(server.status, 1);
  assert.match(server.stderr, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(server.stderr, /ANALYSIS_EXECUTION_MODE/);
});
