import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { ENGINE_COMPAT } from "@repomind/core";
import { createDb, listen } from "@repomind/db";
import { createInstallationTokenProvider } from "@repomind/github/server";
import { artifactStoreFromEnv } from "@repomind/storage";
import { hostedLimits, parseWorkerEnv, requireRuntimeEnv } from "./env";
import { cleanupHandler } from "./jobs/cleanup";
import { userPurgeHandler } from "./jobs/userPurge";
import { featuredRefreshHandler } from "./jobs/featured";
import { repoSyncHandler } from "./jobs/repoSync";
import { snapshotHandler } from "./jobs/snapshot";
import { createLogger } from "./log";
import { alertTask, captureJobError, initSentry } from "./observability";
import { startHealthServer, startHeartbeat } from "./runtime/liveness";
import { defaultTasks, startScheduler } from "./runtime/scheduler";
import { Worker, type Handlers } from "./runtime/worker";

/** Worker entry point (05 §7.1): job slots, heartbeat, health check, scheduler, graceful SIGTERM. */

/** Removes job folders left by a crashed run (RM-0504). */
async function sweepWorkDir(dir: string, olderThanMs = 10 * 60_000): Promise<number> {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  let removed = 0;
  for (const name of await readdir(dir)) {
    const path = join(dir, name);
    const s = await stat(path).catch(() => null);
    if (s && Date.now() - s.mtimeMs > olderThanMs) {
      await rm(path, { recursive: true, force: true, maxRetries: 3 });
      removed++;
    }
  }
  return removed;
}

async function main(): Promise<void> {
  const env = parseWorkerEnv(process.env);
  const log = createLogger({ level: env.LOG_LEVEL, workerId: env.WORKER_ID, version: env.REPOMIND_VERSION });
  requireRuntimeEnv(env);
  initSentry({ dsn: env.SENTRY_DSN, release: env.REPOMIND_VERSION, environment: env.NODE_ENV, workerId: env.WORKER_ID });

  const handle = createDb({ url: env.DATABASE_DIRECT_URL!, mode: "direct", max: env.WORKER_CONCURRENCY + 4, applicationName: `repomind-worker-${env.WORKER_ID}` });
  const listener = createDb({ url: env.DATABASE_DIRECT_URL!, mode: "direct", max: 1, applicationName: "repomind-worker-listen" });
  const store = artifactStoreFromEnv(process.env);
  const tokens =
    env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY
      ? createInstallationTokenProvider({ appId: env.GITHUB_APP_ID, privateKey: env.GITHUB_APP_PRIVATE_KEY })
      : undefined;
  const swept = await sweepWorkDir(env.WORK_DIR);
  if (swept) log.info({ swept }, "removed stale job folders");

  const handlers: Handlers = {
    repo_sync: repoSyncHandler({
      db: handle.db,
      log,
      ...(tokens ? { tokens } : {}),
      ...(env.GITHUB_PUBLIC_INSTALLATION_ID ? { publicInstallationId: env.GITHUB_PUBLIC_INSTALLATION_ID } : {}),
    }),
    featured_refresh: featuredRefreshHandler({ db: handle.db, log }),
    cleanup: cleanupHandler({ db: handle.db, store }),
    user_purge: userPurgeHandler({ db: handle.db }),
  };
  // Kill switch (05 §19): without it the worker leaves snapshot jobs in the queue.
  if (env.ANALYSIS_ENABLED)
    handlers.snapshot = snapshotHandler({
      db: handle.db,
      store,
      workDir: env.WORK_DIR,
      limits: (featured) => hostedLimits(env, featured),
      log,
      ...(tokens ? { tokens } : {}),
      ...(env.SITE_URL && env.INTERNAL_API_SECRET ? { site: { url: env.SITE_URL, secret: env.INTERNAL_API_SECRET } } : {}),
    });

  const worker = new Worker({
    db: handle.db,
    workerId: env.WORKER_ID,
    concurrency: env.WORKER_CONCURRENCY,
    handlers,
    log,
    subscribe: (onJob) => listen(listener.sql, onJob),
    onUnexpectedError: (error, job) => captureJobError(error, { job_id: job.id, job_kind: job.kind }),
  });
  const liveness = startHeartbeat({ db: handle.db, workerId: env.WORKER_ID, version: env.REPOMIND_VERSION, runningJobs: () => worker.runningJobs, log });
  const health = await startHealthServer({
    host: env.HEALTH_HOST,
    port: env.HEALTH_PORT,
    workerId: env.WORKER_ID,
    version: env.REPOMIND_VERSION,
    liveness,
    runningJobs: () => worker.runningJobs,
  });
  const scheduler = startScheduler({
    db: handle.db,
    url: env.DATABASE_DIRECT_URL!,
    enabled: env.SCHEDULER_ENABLED,
    tasks: [...defaultTasks(handle.db), alertTask(handle.db, log)],
    log,
  });
  await worker.start();
  log.info(
    { concurrency: env.WORKER_CONCURRENCY, engineCompat: ENGINE_COMPAT, kinds: Object.keys(handlers), scheduler: env.SCHEDULER_ENABLED },
    "worker started",
  );

  await new Promise<void>((resolve) => {
    const stop = (signal: NodeJS.Signals) => {
      log.info({ signal }, "worker stopping");
      resolve();
    };
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
  });
  // Closing pools rejects whatever is still in flight; that's expected now, not a crash.
  process.on("unhandledRejection", (error) => log.debug({ err: error }, "rejection during shutdown"));
  await worker.stop();
  await scheduler.stop().catch(() => undefined);
  await liveness.stop().catch(() => undefined);
  await new Promise((r) => health.close(r));
  await listener.close().catch(() => undefined);
  await handle.close().catch(() => undefined);
  log.info("worker stopped");
  log.flush();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
