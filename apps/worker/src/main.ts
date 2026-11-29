import { ENGINE_COMPAT } from "@repomind/core";
import { parseWorkerEnv } from "./env";
import { createLogger } from "./log";

/**
 * Worker entry point. The job loop (S05) plugs into `run()`; for now the
 * worker starts, reports its configuration, and shuts down cleanly.
 */
async function main(): Promise<void> {
  const env = parseWorkerEnv(process.env);
  const log = createLogger({ level: env.LOG_LEVEL, workerId: env.WORKER_ID });
  const controller = new AbortController();

  const shutdown = (signal: NodeJS.Signals): void => {
    log.info({ signal }, "worker stopping");
    controller.abort();
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);

  log.info(
    {
      concurrency: env.WORKER_CONCURRENCY,
      engineCompat: ENGINE_COMPAT,
      analysisEnabled: env.ANALYSIS_ENABLED,
    },
    "worker started",
  );

  // Keep the process alive until a shutdown signal; the S05 job loop replaces this heartbeat.
  const heartbeat = setInterval(() => log.debug("worker idle"), 60_000);
  await new Promise<void>((resolve) => {
    if (controller.signal.aborted) return resolve();
    controller.signal.addEventListener("abort", () => resolve(), { once: true });
  });
  clearInterval(heartbeat);

  log.info("worker stopped");
  log.flush();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
