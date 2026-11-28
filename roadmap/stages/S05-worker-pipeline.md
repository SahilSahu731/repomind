# S05 · Worker pipeline

> **Goal:** a hosted pipeline that goes from "someone asked for owner/repo" to "a graph is stored and the snapshot is ready", safely, with progress and correct error codes.
> **Estimate:** 1.5 weeks · **Depends on:** S02, S04 · **Milestone:** — · **Status:** not started

## Why this stage matters

This is where hostile input (other people's repositories) meets our servers. It must be safe (07), fast enough to feel interactive, and boring to operate.

## Exit criteria

- [ ] 50 consecutive analyses of featured repos succeed on the production worker
- [ ] p50 end-to-end time is ≤ 20 s for repos with ≤ 1,000 source files, and progress updates at least every second
- [ ] Crafted bad inputs give the right error codes: a too-large repo, an empty repo, a repo with no JS/TS, a missing repo, a private repo without the app, a tar with `../` entries, and a symlink to `/etc/passwd`
- [ ] The worker deploys automatically from `main` and rolls back with one command
- [ ] Killing the worker mid-job leads to the job being requeued and completed by the restarted worker
- [ ] The health endpoint shows the worker heartbeat; a stopped worker triggers an alert

## Out of scope

- PR reviews (S10), digests (S15)
- Private repos (S10 adds installation tokens, but the code paths are designed for them here)

## Tickets

| ID | Title | Type | Size | Depends on | Status |
|---|---|---|---|---|---|
| RM-0501 | Worker skeleton: slots, shutdown, heartbeat, scheduler | feature | M | RM-0405 | todo |
| RM-0502 | Ref resolution (`lsRefs`) and ref cache | feature | M | RM-0006, RM-0404 | todo |
| RM-0503 | Repository metadata sync | feature | M | RM-0404 | todo |
| RM-0504 | Fetch and extract tarballs safely | feature | M | RM-0501 | todo |
| RM-0505 | Analyzer child process | feature | M | RM-0209, RM-0504 | todo |
| RM-0506 | Snapshot job, end to end | feature | M | RM-0502, RM-0503, RM-0505, RM-0406 | todo |
| RM-0507 | Featured repositories: seed and weekly refresh | feature | S | RM-0506 | todo |
| RM-0508 | Cleanup and retention job | feature | S | RM-0506 | todo |
| RM-0509 | Docker image and deploy pipeline | chore | M | RM-0501 | todo |
| RM-0510 | Worker observability and alerts | chore | M | RM-0506, RM-0509 | todo |

---

### RM-0501 · Worker skeleton: slots, shutdown, heartbeat, scheduler
**Why:** a robust loop that every job kind plugs into.
**Do:**
- [ ] A slot loop (`WORKER_CONCURRENCY`) of claim → dispatch by kind → finish. A per-job heartbeat every 10 s. `requeueStale` every 30 s.
- [ ] `LISTEN jobs` wake-ups with a 5 s poll fallback.
- [ ] Graceful `SIGTERM` handling (05 §7.1).
- [ ] Migration for the `worker_heartbeats` table (05 §5) and a heartbeat writer. Local health server on `127.0.0.1:8081/healthz`.
- [ ] A scheduler leader using `pg_try_advisory_lock`. Read `SCHEDULER_ENABLED`.
**Done when:**
- [ ] Tests with fake handlers cover the slot limit, the shutdown release, and leader election (two workers, one scheduler)
**Refs:** 05 §7.1 · 05 §6

### RM-0502 · Ref resolution (`lsRefs`) and ref cache
**Why:** turn `main` or `tree/feature/x/src` into a commit, cheaply, on every request.
**Do:**
- [ ] `lsRefs()` in `@repomind/github`, using git smart HTTP protocol v2 with `fetch` (05 §10.3): pkt-line encode and decode, `symrefs`, `peel`, `ref-prefix`. Optional basic-auth with an installation token.
- [ ] `resolveRef(owner, repo, refAndPath)`: the longest-ref matching for slash refs, full SHAs, and short-SHA expansion via REST.
- [ ] Cache in `repository_refs` plus an in-memory LRU, with the TTLs in 04 §5.
- [ ] Map 404s and 401s to `REPO_NOT_FOUND` and `REF_NOT_FOUND`.
**Done when:**
- [ ] Unit tests on recorded responses (fixtures), including `vercel/next.js`
- [ ] An integration test against live GitHub (manual or nightly) passes
- [ ] Works from a Vercel function (no `git` binary)
**Refs:** 05 §10.3 · ADR-018 · RM-0006 report

### RM-0503 · Repository metadata sync
**Why:** we need ids, default branches, privacy, and stars, without burning the API quota.
**Do:**
- [ ] `repo_sync` job and an inline helper. Call `GET /repos/{o}/{r}` with our installation token (`GITHUB_PUBLIC_INSTALLATION_ID`) and `If-None-Match`. Follow 301 redirects for renamed repos and update the owner and name.
- [ ] Refresh at most every 24 h. Log `x-ratelimit-remaining`. Back off on 403/429 with `retry-after`.
**Done when:**
- [ ] Tests on recorded responses cover 200, 304, 301 (renamed), 404, and 403 (rate limited)
**Refs:** 04 §3.4 · 05 §5

### RM-0504 · Fetch and extract tarballs safely
**Why:** this is the most dangerous code in RepoMind (07 T1–T3).
**Do:**
- [ ] Stream the download from codeload (public) or the API tarball (private, with the token) into `WORK_DIR/{jobId}`, with a byte counter and a timeout (05 §7.2).
- [ ] Extract with `tar.x({ strict: true, filter })` and the exact filter in 05 §7.4. Count files and bytes, and stop with `REPO_TOO_LARGE`.
- [ ] Reuse the ideas from the legacy cloner (tag `legacy-v0`, `src/lib/services/cloner.ts`) where they fit. Never shell out.
- [ ] Always clean up the job folder in `finally`, and sweep old folders when the worker starts.
**Done when:**
- [ ] Malicious tarball fixtures (path traversal, absolute paths, symlinks, hard links, devices, NUL bytes, a deep nesting bomb, a huge file, too many files) are all rejected or skipped as specified
- [ ] No file is ever written outside the job folder (asserted in tests)
**Refs:** 05 §7.2 · 05 §7.4 · 07 T1–T3

### RM-0505 · Analyzer child process
**Why:** isolate the engine: memory limits, kill on timeout, no secrets.
**Do:**
- [ ] `analyzer.js` entry point. The parent forks it with `--max-old-space-size` and a minimal explicit `env`, uses the IPC protocol in 05 §7.2, writes the graph to a file, and SIGKILLs it after the timeout.
- [ ] Map child results to error codes: `ANALYSIS_TIMEOUT`, `ANALYSIS_FAILED`, `LANGUAGE_UNSUPPORTED`, `REPO_EMPTY`.
- [ ] Throttle progress to one write every 500 ms into `jobs.progress`.
**Done when:**
- [ ] Tests:
  - a hanging child is killed on time;
  - a child that runs out of memory is reported as `ANALYSIS_FAILED`;
  - the child's environment has no secrets;
  - progress arrives in order
**Refs:** 05 §7.2 · 07 §4.2

### RM-0506 · Snapshot job, end to end
**Why:** put it all together.
**Do:**
- [ ] The `snapshot` handler, following the steps in 05 §7.2:
  - mark running, get a token if needed, fetch, extract, analyze;
  - `validateGraph`, gzip, sha256, upload;
  - a transaction that marks the snapshot ready, sets the latest snapshot, and completes the job;
  - revalidate the web cache; clean up.
- [ ] Idempotent: if the snapshot is already `ready`, complete at once.
- [ ] Store `stats` with the summary, the top 10 hotspots, and up to 20 entry points (for SEO and lists).
- [ ] `POST /api/internal/revalidate` in the web app (bearer `INTERNAL_API_SECRET`) calls `revalidateTag` or `updateTag` for the repo (check the Next.js 16 docs for which).
**Done when:**
- [ ] An integration test runs a real small repo through the whole pipeline against Docker Postgres and MinIO
- [ ] The exit criteria error-code cases pass
**Refs:** 05 §7.2 · 04 §3.2 · 04 §4.1

### RM-0507 · Featured repositories: seed and weekly refresh
**Why:** popular repos must be instant: they are what people try first.
**Do:**
- [ ] `apps/worker/seed/featured.json`: 200 JS/TS repos, picked by hand across frameworks, with a rank.
- [ ] A seed command upserts them (setting `featured_rank`) and enqueues snapshots at priority 20 with featured limits (05 §9.6).
- [ ] A weekly `featured_refresh` scheduler job re-checks heads and enqueues changed ones. Featured snapshots are `pinned`.
**Done when:**
- [ ] All 200 have ready snapshots on production, and failures are listed and triaged
**Refs:** 05 §9.6 · 08 §9

### RM-0508 · Cleanup and retention job
**Why:** keep storage and tables small without losing anything that matters.
**Do:**
- [ ] A daily `cleanup` job implementing 05 §5.1: old snapshots and their artifacts (keep the latest 5 per repo and anything pinned), finished jobs older than 30 days, webhook deliveries, and the audit log after a year.
- [ ] Delete artifacts first, then rows. Safe to re-run.
**Done when:**
- [ ] A test with a seeded database keeps exactly the right rows and objects
**Refs:** 05 §5.1

### RM-0509 · Docker image and deploy pipeline
**Why:** one-command deploys and rollbacks for a single VPS.
**Do:**
- [ ] A multi-stage Dockerfile based on `node:22-slim`:
  - pnpm `deploy --filter worker`;
  - a non-root user;
  - a read-only root filesystem except `WORK_DIR` (tmpfs or a volume);
  - a health check.
- [ ] `docker-compose.yml` on the VPS for the `worker` and `worker-dev` services.
- [ ] A GitHub Actions workflow: build → push to GHCR (tagged with the SHA) → SSH deploy → wait for health. Add a rollback snippet to 08 §3.
- [ ] Harden the VPS (07 T19): SSH keys only, firewall, automatic updates.
**Done when:**
- [ ] A merge to `main` deploys within 10 minutes
- [ ] A rollback to the previous image works in a drill
**Refs:** 08 §3 · 07 T19 · ADR-010

### RM-0510 · Worker observability and alerts
**Why:** know when it breaks before users tell you.
**Do:**
- [ ] Sentry in the worker with the tags from 05 §21. pino logs with the standard fields.
- [ ] SQL views `v_queue_depth`, `v_job_durations_24h`, `v_snapshot_outcomes_24h`.
- [ ] `/api/health` in the web app returns the worker heartbeat age and queue stats.
- [ ] Set up the uptime monitor and a scheduled failure-rate and backlog check job that emails alerts (08 §5).
**Done when:**
- [ ] Stopping the dev worker produces an alert within 5 minutes
- [ ] The views return correct numbers on seeded data
**Refs:** 05 §21 · 08 §5

---

## Retro (fill in when the stage is done)
- Keep:
- Change:
- Drop:
