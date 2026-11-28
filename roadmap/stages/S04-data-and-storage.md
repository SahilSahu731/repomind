# S04 · Data and storage

> **Goal:** the new database schema, typed data access, the Postgres job queue, and the artifact store, all tested against real containers.
> **Estimate:** 1 week · **Depends on:** S01 (can run alongside S02) · **Milestone:** — · **Status:** not started

## Why this stage matters

The worker (S05), the viewer (S06), and every account feature depend on these tables and the queue. Getting the queue's concurrency right here prevents the worst class of bugs: jobs run twice, or never.

## Exit criteria

- [ ] Migrations apply cleanly to an empty database, both on the dev and prod Supabase projects
- [ ] Integration tests run in CI against Docker Postgres and MinIO
- [ ] Queue test: 4 concurrent claimers on 1,000 jobs, where every job runs exactly once, stale jobs are requeued, and backoff works
- [ ] Artifacts upload and download through `@repomind/storage` on R2 dev buckets; 10 §2 Q6 is answered
- [ ] `docker compose -f docker-compose.dev.yml up` gives a working local stack

## Out of scope

- Tables for later stages (they're created in their own tickets: S10 and S15)
- Porting the old sign-in code to the new schema (S07). Until then, the old code keeps using the legacy database.

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-0401 | Provision databases, buckets, and the CDN domain | chore | S | RM-0002 | todo |
| RM-0402 | Schema v1 and migrations | feature | M | RM-0105 | todo |
| RM-0403 | DB client, connection modes, and the local stack | feature | M | RM-0402 | todo |
| RM-0404 | Repository, ref, and snapshot data access | feature | M | RM-0403 | todo |
| RM-0405 | Job queue library | feature | L | RM-0403 | todo |
| RM-0406 | Artifact store (`@repomind/storage`) | feature | M | RM-0401, RM-0105 | todo |

---

### RM-0401 · Provision databases, buckets, and the CDN domain
**Why:** real infrastructure for dev and production, separate from the legacy project.
**Do:**
- [ ] Create the Supabase projects `repomind-dev` and `repomind-prod`. Prod is on the Pro plan by launch (08 §10).
- [ ] Create the R2 buckets: `repomind-dev-public`, `repomind-dev-private`, `repomind-public`, `repomind-private`, and `repomind-backups`. Connect the custom domain `cdn.repomind.dev` to the public bucket, and set its CORS to allow `GET` from any origin.
- [ ] Create scoped R2 keys: the worker gets read/write; the web gets read-only, plus signing for the private bucket.
- [ ] Put the env vars in Vercel and in the password manager (05 §19).
**Done when:**
- [ ] Everything is reachable with the scoped keys from a local script
- [ ] 08 §1–2 lists the resources
**Refs:** 08 §1–2 · ADR-005

### RM-0402 · Schema v1 and migrations
**Why:** one clear data model for the new product.
**Do:**
- [ ] Write the Drizzle schema in `packages/db/src/schema/` for the RM-0402 tables in 05 §5 (users, user_github_tokens, repositories, repository_refs, snapshots, jobs, webhook_deliveries, github_installations, installation_repositories, user_installations, audit_log), plus the `set_updated_at` trigger.
- [ ] Generate SQL migrations and review them by hand: the partial indexes, the generated `full_name_lower` column, and the checks.
- [ ] Enable RLS with no policies on every table.
- [ ] Move `supabase/schema.sql` to `supabase/legacy/schema.sql` with a README saying it is not used by the new code.
**Done when:**
- [ ] `pnpm --filter @repomind/db migrate` on an empty Postgres creates exactly the schema in 05 §5
- [ ] A schema snapshot test passes
**Refs:** 05 §5 · ADR-007

### RM-0403 · DB client, connection modes, and the local stack
**Why:** serverless and long-running processes need different connection settings.
**Do:**
- [ ] `createDb({ url, mode: "pooled" | "direct" })` using postgres.js. Pooled mode uses the Supabase transaction pooler with `prepare: false`; direct mode is for the worker (LISTEN) and migrations. Add a transaction helper.
- [ ] `docker-compose.dev.yml`: Postgres 16, MinIO with buckets created on startup, and smee forwarding (optional profile).
- [ ] Test helpers: a fresh schema per test file (template database or `TRUNCATE`).
- [ ] CI service containers for Postgres and MinIO.
**Done when:**
- [ ] Integration tests run locally with one command and in CI
- [ ] Pooled mode works from a Vercel preview function (a smoke route)
**Refs:** 05 §6.4 · 08 §1

### RM-0404 · Repository, ref, and snapshot data access
**Why:** typed functions instead of SQL spread across routes.
**Do:**
- [ ] In `packages/db`:
  - `getRepositoryByFullName`, `upsertRepositoryFromGitHub`;
  - `getRef` and `putRef` (with TTL checks);
  - `getSnapshot(repoId, sha, compat)`, `getLatestReadySnapshot(repoId)`;
  - `ensureSnapshotRow(repoId, sha, compat, priority, reason)`, which inserts the snapshot plus its job and handles the dedupe race with `on conflict`;
  - `markSnapshotRunning`, `markSnapshotReady`, `markSnapshotFailed`;
  - `setLatestSnapshot`, with the forward-only rule from 04 §6.
- [ ] Permanent-failure rules from 04 §3.2 (no retry for 7 days or until compat changes).
**Done when:**
- [ ] Concurrency test: 20 parallel `ensureSnapshotRow` calls for the same commit create one snapshot and one job
- [ ] The forward-only test passes
**Refs:** 04 §3.2 · 04 §6 · 05 §5

### RM-0405 · Job queue library
**Why:** reliable background work without Redis.
**Do:**
- [ ] `enqueue`, `claim`, `heartbeat`, `complete`, `fail` (retryable, with backoff), `failNow`, `cancel`, `requeueStale`, and `listen(onNotify)`, exactly as in 05 §6.
- [ ] Typed payloads per job kind (zod), matching 05 §6.2. Priority constants from 05 §6.3.
- [ ] Queue-position estimate for `JobView.queuePosition`.
**Done when:**
- [ ] The concurrency test in this stage's exit criteria passes
- [ ] A dedupe test: enqueueing the same key twice returns one job, and the higher priority wins
**Refs:** 05 §6 · ADR-006

### RM-0406 · Artifact store (`@repomind/storage`)
**Why:** one place that knows keys, compression, headers, and visibility.
**Do:**
- [ ] Implement the `ArtifactStore` interface (05 §8.3) with `@aws-sdk/client-s3` against R2 and MinIO: key scheme, gzip, headers, metadata, signed URLs, delete.
- [ ] **Verify** that R2 serves `Content-Encoding: gzip` unchanged through `cdn.repomind.dev` to a browser `fetch`. If it doesn't, switch to plain JSON stored and compressed at the edge, update 05 §8.2, and answer Q6.
**Done when:**
- [ ] Integration tests pass against MinIO
- [ ] A manual check from a browser on the dev CDN works and is written into 05 §8.2
**Refs:** 05 §8 · ADR-005

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:
