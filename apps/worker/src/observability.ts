import * as Sentry from "@sentry/node";
import { listWorkers, oldestQueuedSeconds, PRIORITY, snapshotFailureRate, type Db } from "@repomind/db";
import type { Logger } from "pino";
import type { ScheduledTask } from "./runtime/scheduler";

/** Sentry and the scheduled backlog / failure-rate check (05 §21, 08 §5, RM-0510). */

export function initSentry(input: { dsn?: string | undefined; release: string; environment: string; workerId: string }): boolean {
  if (!input.dsn) return false;
  Sentry.init({
    dsn: input.dsn,
    release: input.release,
    environment: input.environment,
    serverName: input.workerId,
    tracesSampleRate: 0,
    sendDefaultPii: false,
    initialScope: { tags: { service: "worker", version: input.release } },
  });
  return true;
}

/** Reports a job failure with the 05 §21 tags. Expected outcomes (JobError with a code) aren't sent. */
export function captureJobError(error: unknown, tags: { job_id: string; job_kind: string; repo?: string; error_code?: string }): void {
  Sentry.withScope((scope) => {
    for (const [k, v] of Object.entries(tags)) if (v) scope.setTag(k, v);
    Sentry.captureException(error);
  });
}

export interface AlertThresholds {
  /** Priority ≥ 80 jobs waiting longer than this (s). */
  urgentBacklogSeconds: number;
  /** Any job waiting longer than this (s). */
  backlogSeconds: number;
  /** Failure share over the last hour, excluding expected outcomes. */
  failureRate: number;
  /** Ignore the rate below this many finished snapshots. */
  minSample: number;
}

export const DEFAULT_THRESHOLDS: AlertThresholds = { urgentBacklogSeconds: 300, backlogSeconds: 3600, failureRate: 0.1, minSample: 10 };

export async function checkAlerts(db: Db, t: AlertThresholds = DEFAULT_THRESHOLDS): Promise<string[]> {
  const alerts: string[] = [];
  const urgent = await oldestQueuedSeconds(db, PRIORITY.PR_REVIEW);
  if (urgent > t.urgentBacklogSeconds) alerts.push(`urgent queue backlog: oldest priority ≥ 80 job waited ${urgent} s`);
  const any = await oldestQueuedSeconds(db, 0);
  if (any > t.backlogSeconds) alerts.push(`queue backlog: oldest job waited ${any} s`);
  const rate = await snapshotFailureRate(db, 60);
  if (rate.finished >= t.minSample && rate.rate > t.failureRate)
    alerts.push(`snapshot failure rate ${(rate.rate * 100).toFixed(1)}% (${rate.failed}/${rate.finished}) in the last hour`);
  const workers = await listWorkers(db);
  if (!workers.some((w) => w.ageSeconds <= 120)) alerts.push("no worker heartbeat in the last 120 s");
  return alerts;
}

/** Every 15 minutes on the scheduler leader: log at error level and send to Sentry, whose alert rules email us. */
export function alertTask(db: Db, log: Logger, everyMs = 15 * 60_000): ScheduledTask {
  let last = 0;
  return {
    name: "alerts",
    async run(now) {
      if (now.getTime() - last < everyMs) return;
      last = now.getTime();
      for (const alert of await checkAlerts(db)) {
        log.error({ alert }, "ALERT");
        Sentry.captureMessage(`ALERT: ${alert}`, "error");
      }
    },
  };
}
