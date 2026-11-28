# 08 · Operations

How RepoMind is deployed, watched, fixed, backed up, paid for, and supported. It is written so one person can run it.

## 1. Environments

| | Local | Preview / dev | Production |
|---|---|---|---|
| Web | `pnpm dev` (localhost:3000) | Vercel preview per PR | Vercel production, `repomind.dev` |
| Worker | `pnpm --filter worker dev` | `worker-dev` container on the VPS | `worker` container on the VPS |
| Database | Supabase local (`supabase start`, Docker) | Supabase project `repomind-dev` | Supabase project `repomind-prod` |
| Storage | MinIO (Docker) | R2 buckets `repomind-dev-public` / `-private` | R2 `repomind-public` / `repomind-private`, `cdn.repomind.dev` |
| GitHub App | RepoMind Dev (webhooks through smee.io) | RepoMind Dev | RepoMind |
| Analytics / errors | Off / off | PostHog dev project / Sentry `dev` env | PostHog prod / Sentry `production` |
| Email | Logged to console | Resend test mode | Resend |

`docker compose -f docker-compose.dev.yml up` starts Postgres, MinIO, and smee forwarding for local work (created in RM-0403).

## 2. Accounts and access

Keep a private (not in git) ops note listing for each account: owner email, 2FA method, recovery codes location, billing, and who else has access.

| Account | Used for |
|---|---|
| GitHub (org or user) | Code, Actions, the two GitHub Apps, security settings |
| Domain registrar + Cloudflare | Domain, DNS, R2, CDN, email DNS records |
| Vercel | Web hosting |
| Supabase | Postgres (dev and prod projects) |
| Hetzner Cloud | Worker VPS |
| Upstash | Rate limiting |
| Sentry, PostHog | Errors, analytics |
| Resend | Email |
| npm | Publishing `@repomind/*` and `repomind` (trusted publishing from GitHub Actions) |
| Chrome Web Store, Firefox AMO, Edge Add-ons | Browser extension |
| VS Code Marketplace (Azure DevOps publisher), Open VSX | VS Code extension |
| Password manager | All of the above |

**Rule:** every account has 2FA, and recovery codes are stored in the password manager.

## 3. Deploys

| What | How | Rollback |
|---|---|---|
| **Web** | Vercel Git integration: every PR gets a preview; merging to `main` deploys production. Project root `apps/web`. Build: `turbo run build --filter=web...` | Vercel "Promote previous deployment" (instant) |
| **Worker** | GitHub Actions on `main`, when `apps/worker` or its dependencies changed: build the Docker image → push to GHCR tagged with the git SHA → SSH to the VPS → `docker compose pull && docker compose up -d worker` → wait for the health check | `WORKER_IMAGE_TAG=<previous sha> docker compose up -d worker` (the last 10 images are kept) |
| **DB migrations** | A GitHub Actions job `migrate` runs `drizzle-kit migrate` against production **before** the worker deploy, in the protected `production` environment (manual approval) | Write a forward fix. Migrations follow expand → migrate → contract, so the previous code version always still works |
| **npm packages** | Changesets release PR → merge → Actions publishes with provenance through trusted publishing | `npm deprecate` the bad version and publish a fix (never unpublish) |
| **Browser extension** | Tag `extension-v*` → Actions builds zips → manual upload (later: store APIs) | Re-submit the previous version |
| **VS Code extension** | Tag `vscode-v*` → Actions `vsce publish` + `ovsx publish` (approval required) | Publish the previous version as a new patch |

### 3.1 Migration rules
1. Never edit a migration that has run in production.
2. **Expand first:** add nullable columns or new tables; deploy code that writes both shapes; backfill; then **contract** (drop the old shape) in a later PR.
3. Every migration is tested against a copy of the dev database before production.
4. Long backfills run as jobs, never inside a migration.

## 4. Configuration and secrets

- Web: Vercel environment variables (Preview and Production scopes kept separate).
- Worker: `/opt/repomind/.env` on the VPS (mode 600, owned by the deploy user), written from the password manager. Never committed.
- GitHub Actions: repository secrets for the SSH deploy key and the GHCR token. The production `migrate` job uses the protected environment's secrets.
- Rotation is in §7.11.

## 5. Monitoring and alerts

| Signal | Source | Alert when | Goes to |
|---|---|---|---|
| Site up | Uptime monitor (Better Stack or UptimeRobot free tier) on `/` and `/api/health` | 2 failed checks in a row | Email + phone push |
| Worker alive | `/api/health` → `workerHeartbeatAgeSeconds` | > 120 s | Email + push |
| Queue backlog | `/api/health` → `oldestQueuedSeconds` | > 300 s for priority ≥ 80 jobs, or > 3,600 s for any | Email |
| Analysis failure rate | `v_snapshot_outcomes_24h` (checked by a scheduled job) | > 10% failed (excluding too-large and unsupported) over 1 hour | Email |
| Error spike | Sentry | New issue, or > 50 events in 10 minutes | Email |
| Webhook lag | `v_webhook_lag` | p90 > 60 s | Email |
| GitHub rate limit | Worker logs `x-ratelimit-remaining` | < 10% remaining | Email |
| Cost | Vercel, Supabase, Cloudflare, Hetzner billing alerts | > 80% of monthly budget (§10) | Email |
| Storage | R2 usage | > 8 GB | Email |

Dashboards:
- PostHog: funnel (landing → map viewed → interacted → install), retention (W1–W8), `map_viewed` by source, `analysis_finished` duration and failures.
- Supabase SQL: the queue and job views from 05 §21.

## 6. Daily and weekly routine

- **Daily (5 minutes):** open the health endpoint, Sentry's new issues, and the failed-analysis list by error code.
- **Weekly (in the Monday review):**
  - metrics against 01 §11 targets;
  - top 5 failure codes and the "wrong edge" reports;
  - the dependency update PR;
  - costs.

## 7. Runbooks

### 7.1 Worker down
1. `/api/health` shows an old heartbeat. SSH to the VPS: `docker compose ps`, `docker compose logs --tail 200 worker`.
2. Restart: `docker compose up -d worker`. If it crash-loops after a deploy, roll back the image tag (§3).
3. Jobs stuck as `running` are requeued automatically 2 minutes after their last heartbeat.

### 7.2 Queue backlog
1. Check `v_queue_depth`. Is the backlog interactive (100) or precompute (20)?
2. If precompute is crowding the queue, pause the scheduler (`SCHEDULER_ENABLED=false`) until it clears.
3. If load is real, raise `WORKER_CONCURRENCY` (CPU allowing) or start a second VPS with the same compose file. The queue is safe for many workers.

### 7.3 GitHub rate limit exhausted
1. Logs show 403/429 with `x-ratelimit-remaining: 0`. Jobs back off on their own.
2. Make sure ETags are being sent (304s don't cost quota). Lengthen the metadata refresh period.
3. Ref resolution and tarballs don't use the REST quota; only metadata does. Maps keep working with slightly stale metadata.

### 7.4 Spike in analysis failures
1. Group failures by `error_code` and repo. One repo crashing → open an engine bug with the repo and commit.
2. A new error across many repos after a deploy → roll back the worker (§7.5).

### 7.5 Bad engine release
1. Roll back the worker image. Snapshots are keyed by `ENGINE_COMPAT`, so snapshots from the old compat are still valid and served.
2. Snapshots produced by the bad compat number: delete them with `delete from snapshots where engine_compat = X` (the artifacts are removed by the next `cleanup`), then fix forward with a new compat number.

### 7.6 Webhooks failing
1. Vercel function logs for `/api/github/webhook`. Check the signature secret matches the App settings.
2. After fixing, redeliver failed deliveries from the GitHub App's "Advanced → Recent deliveries" page. Handlers are idempotent.

### 7.7 CDN or R2 problems
Maps fail to load while pages and APIs work. Check Cloudflare status and the R2 custom domain settings. Nothing needs repair afterwards; artifacts are immutable.

### 7.8 Postgres problems
Check the Supabase status page and the connection count. Web uses the transaction pooler; the worker uses one direct connection plus a small pool (≤ 5). If you are near the connection limits, lower `WORKER_CONCURRENCY`.

### 7.9 Traffic spike (we went viral)
1. Confirm CDN hit rates (graphs, embeds) and that featured repos are precomputed.
2. Rate limits protect the queue. Temporarily tighten the anonymous limit if the backlog grows (env var `RATE_LIMIT_ANON_ANALYSES_PER_HOUR`).
3. Start a second worker VPS (prepared in RM-1104).
4. Post a status note if waits pass 2 minutes.

### 7.10 Abuse
Block a repo by setting `repositories.blocked_reason`. Block IPs with a Cloudflare WAF rule or the Upstash deny list. To stop analyses entirely, set `ANALYSIS_ENABLED=false`; cached maps keep working.

### 7.11 A secret leaked
1. **Rotate immediately:**
   - GitHub App private key: generate a new key, deploy it, then delete the old one;
   - webhook secret: update the App and the env together;
   - `NEXTAUTH_SECRET`: all users get signed out;
   - `SERVER_ENCRYPTION_KEY`: re-encrypt with a script that knows both keys; if the old key is lost, delete the stored user tokens and users simply sign in again;
   - R2, Supabase, Upstash, Resend, and Sentry keys: rotate in each provider.
2. Remove the secret from git history if it was committed. Treat it as leaked anyway.
3. Follow incident response (07 §7).

## 8. Backups and restore

- **Database:** a nightly GitHub Actions job runs `pg_dump` (custom format) of production, encrypts it with `age` (the public key is in the repo; the private key is in the password manager), and uploads it to the R2 bucket `repomind-backups` with 14-day retention. Supabase's free plan has no automatic backups; the Pro plan adds daily backups, which complement ours.
- **Artifacts:** not backed up. They can be recomputed from GitHub.
- **Restore drill:** once before launch (RM-1104), then quarterly:
  1. restore the latest dump into a scratch database;
  2. run the app against it;
  3. note how long it took in this file.

| Drill date | Duration | Notes |
|---|---|---|
| (fill in) | | |

## 9. Scheduled jobs

| Job | When | Where |
|---|---|---|
| Requeue stale jobs | Every 30 s | Worker (any) |
| `featured_refresh` | Mondays 03:00 UTC | Worker scheduler |
| `cleanup` (retention, 05 §5.1) | Daily 04:00 UTC | Worker scheduler |
| `digest` | Mondays 08:00 UTC (S15) | Worker scheduler |
| Failure-rate and backlog check | Every 15 min | Worker scheduler (sends alert emails) |
| Database backup | Daily 02:00 UTC | GitHub Actions |
| Accuracy benchmark | Nightly | GitHub Actions |
| Dependency updates | Weekly | Renovate |

## 10. Costs

Monthly, at launch scale. Prices are approximate; check current plans.

| Service | Plan | Cost | Upgrade trigger |
|---|---|---|---|
| Vercel | Hobby → Pro | $0 → $20 | Hobby is for non-commercial use: upgrade before any paid feature (S17) or when you hit usage limits |
| Supabase | Pro (from launch) | $25 | Free projects pause when inactive and have no backups, so production uses Pro |
| Hetzner VPS (2–4 vCPU, 4–8 GB) | CX22/CX32 | ~$5–10 | Queue wait p90 > 60 s → second box |
| Cloudflare R2 | Free tier (10 GB, free egress) | $0 | > 10 GB stored |
| Upstash Redis | Free tier | $0 | Command limits |
| Sentry | Developer (free) | $0 | Event quota |
| PostHog | Free (1M events) | $0 | > 1M events |
| Resend | Free (3,000 emails) | $0 | Digest > 3,000 a month |
| Domain | — | ~$1 (≈ $12 a year) | — |
| **Total** | | **≈ $30–60 a month** | |

Budget alarm: if the monthly cost passes $100 before revenue, review caching and limits before paying more.

## 11. Support

| Channel | For | Response target |
|---|---|---|
| GitHub Issues | Bugs, wrong edges, feature requests (with templates) | 2 business days to triage |
| GitHub Discussions | Questions, show-and-tell | Best effort |
| Security email / private vulnerability reporting | Security reports | 3 business days |
| Privacy email | Deletion, export, takedowns | 7 days |

- **Labels:** `bug`, `accuracy` (wrong or missing edges), `feature`, `docs`, `good first issue`, `help wanted`, `language:python`, and so on, plus `stage:Sxx` once something is planned.
- **"Wrong edge" reports** are triaged weekly: reproduce with a fixture, fix, bump compat.
- **Feature requests** go to the parking lot unless they fit the current stage.

## 12. Launch-week checklist

- [ ] Second worker box ready (same compose file), started the day before launch
- [ ] 200+ featured repos precomputed and checked by eye (no broken maps)
- [ ] Alerts tested: kill the worker on staging and confirm the alert arrives
- [ ] Rate limits and kill switches tested (`ANALYSIS_ENABLED`, `PR_COMMENTS_ENABLED`)
- [ ] Backup and restore drill done in the last 14 days
- [ ] Status page up at `/-/status`
- [ ] Replies drafted for "my repo is too big", "wrong edge", and "private repo"
- [ ] You have time blocked to watch metrics and answer comments for 48 hours
