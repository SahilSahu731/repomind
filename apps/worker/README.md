# @repomind/worker

The analysis worker (05 §7): claims jobs from the Postgres queue, downloads repository tarballs,
extracts them safely, runs `@repomind/core` in a memory-capped child process, uploads the graph,
and marks snapshots ready. Runs in Docker on a VPS (03 §6, [deploy/worker](../../deploy/worker)).

```sh
docker compose -f docker-compose.dev.yml up -d          # Postgres + MinIO (repo root)
pnpm db:migrate                                         # with DATABASE_DIRECT_URL set
cp apps/worker/.env.example apps/worker/.env.local      # then edit
pnpm --filter @repomind/worker dev                      # tsx watch
pnpm --filter @repomind/worker build                    # dist/main.js + dist/analyzer.js
pnpm --filter @repomind/worker seed:featured            # RM-0507: 200 featured repos
```

`dev` and `seed:featured` load `apps/worker/.env.local` when it exists; exported variables win.

| Piece | Where |
|---|---|
| Slots, heartbeats, shutdown | `src/runtime/worker.ts` |
| worker_heartbeats, `/healthz` | `src/runtime/liveness.ts` |
| Scheduler leader (advisory lock), stale requeue | `src/runtime/scheduler.ts` |
| Download and safe extraction (07 T1–T3) | `src/pipeline/` |
| Analyzer child (IPC, timeout, no secrets) | `src/analyzer/` |
| Jobs: snapshot, repo_sync, featured_refresh, cleanup | `src/jobs/` |
| Sentry and alert checks | `src/observability.ts` |
