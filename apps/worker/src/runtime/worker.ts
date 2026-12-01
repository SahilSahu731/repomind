import { setTimeout as sleep } from "node:timers/promises";
import {
  claim,
  complete,
  fail,
  failNow,
  heartbeat,
  release,
  type Db,
  type Job,
  type JobKind,
  type JobProgress,
} from "@repomind/db";
import type { Logger } from "pino";
import { isJobError } from "./errors";

/** The job loop (05 §7.1, RM-0501): N slots of claim → handle → finish, with heartbeats and a clean shutdown. */

export interface JobContext<K extends JobKind = JobKind> {
  job: Job<K>;
  workerId: string;
  /** Aborted when the worker shuts down past its grace period or loses the job's lock. */
  signal: AbortSignal;
  /** Records progress; written at most every 500 ms, in order. */
  progress(p: Omit<JobProgress, "startedAt"> & { startedAt?: string }): void;
  log: Logger;
}

/** Return `{ completed: true }` when the handler completed the job itself (e.g. in its own transaction). */
export type HandlerResult = { completed: true } | { result: unknown } | void;
export type Handler<K extends JobKind = JobKind> = (ctx: JobContext<K>) => Promise<HandlerResult>;
export type Handlers = { [K in JobKind]?: Handler<K> };

export interface WorkerOptions {
  db: Db;
  workerId: string;
  concurrency: number;
  handlers: Handlers;
  log: Logger;
  /** Subscribes to new-job notifications (LISTEN jobs); returns an unsubscribe function. */
  subscribe?: (onJob: (kind: JobKind) => void) => Promise<() => Promise<void>>;
  heartbeatMs?: number;
  pollMs?: number;
  progressMs?: number;
  shutdownGraceMs?: number;
  /** Called for failures that aren't an expected JobError (bugs): send them to Sentry. */
  onUnexpectedError?: (error: unknown, job: Job) => void;
}

interface Running {
  job: Job;
  controller: AbortController;
  done: Promise<void>;
}

export class Worker {
  private readonly kinds: JobKind[];
  private readonly running = new Map<string, Running>();
  private readonly waiters = new Set<() => void>();
  private stopping = false;
  private slots: Promise<void>[] = [];
  private unsubscribe: (() => Promise<void>) | null = null;
  /** Jobs handed back to the queue at shutdown; their late results are ignored. */
  private readonly released = new Set<string>();

  constructor(private readonly o: WorkerOptions) {
    this.kinds = Object.keys(o.handlers) as JobKind[];
  }

  get runningJobs(): number {
    return this.running.size;
  }

  async start(): Promise<void> {
    if (this.o.subscribe) {
      try {
        this.unsubscribe = await this.o.subscribe((kind) => {
          if (this.kinds.includes(kind)) this.wakeOne();
        });
      } catch (error) {
        this.o.log.warn({ err: error }, "LISTEN failed; polling only");
      }
    }
    this.slots = Array.from({ length: this.o.concurrency }, (_, i) => this.slot(i));
  }

  /** Stops claiming, waits up to the grace period, then releases what's still running (05 §7.1). */
  async stop(): Promise<void> {
    if (this.stopping) return;
    this.stopping = true;
    for (const wake of this.waiters) wake();
    await this.unsubscribe?.().catch(() => undefined);
    const grace = this.o.shutdownGraceMs ?? 30_000;
    const all = Promise.all([...this.running.values()].map((r) => r.done));
    const finished = await Promise.race([all.then(() => true), sleep(grace).then(() => false)]);
    if (!finished) {
      for (const r of this.running.values()) {
        this.released.add(r.job.id);
        r.controller.abort(new Error("worker shutting down"));
        const ok = await release(this.o.db, r.job.id, this.o.workerId).catch(() => false);
        this.o.log.warn({ job_id: r.job.id, job_kind: r.job.kind, released: ok }, "released job at shutdown");
      }
      // Give aborted handlers a moment to clean up their work folders.
      await Promise.race([all, sleep(5_000)]);
    }
    await Promise.all(this.slots);
  }

  private wakeOne(): void {
    const [first] = this.waiters;
    if (first) {
      this.waiters.delete(first);
      first();
    }
  }

  private wait(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.waiters.delete(done);
        resolve();
      };
      const timer = setTimeout(done, ms);
      this.waiters.add(done);
    });
  }

  private async slot(index: number): Promise<void> {
    const pollMs = this.o.pollMs ?? 5_000;
    while (!this.stopping) {
      let job: Job | null = null;
      try {
        job = await claim(this.o.db, this.o.workerId, this.kinds);
      } catch (error) {
        this.o.log.error({ err: error, slot: index }, "claim failed");
        await this.wait(pollMs);
        continue;
      }
      if (!job) {
        await this.wait(pollMs);
        continue;
      }
      // Another job may be waiting: let an idle slot look too.
      this.wakeOne();
      await this.run(job);
    }
  }

  private async run(job: Job): Promise<void> {
    const { db, workerId } = this.o;
    const log = this.o.log.child({ job_id: job.id, job_kind: job.kind, attempt: job.attempts });
    const controller = new AbortController();
    const startedAt = new Date().toISOString();
    let pending: JobProgress | null = null;
    let lastWrite = 0;
    let writing: Promise<unknown> = Promise.resolve();
    let progressTimer: NodeJS.Timeout | null = null;
    const progressMs = this.o.progressMs ?? 500;

    const beat = (progress?: JobProgress) => {
      writing = writing
        .then(() => heartbeat(db, job.id, workerId, progress))
        .then((alive) => {
          if (!alive && !controller.signal.aborted) {
            log.warn("lost the job's lock (cancelled or requeued); stopping");
            controller.abort(new Error("lock lost"));
          }
        })
        .catch((error: unknown) => log.warn({ err: error }, "heartbeat failed"));
      return writing;
    };
    const flush = () => {
      progressTimer = null;
      if (!pending) return;
      const p = pending;
      pending = null;
      lastWrite = Date.now();
      void beat(p);
    };
    const heartbeatTimer = setInterval(() => void beat(), this.o.heartbeatMs ?? 10_000);

    let resolveDone!: () => void;
    const done = new Promise<void>((r) => (resolveDone = r));
    this.running.set(job.id, { job, controller, done });
    const t0 = performance.now();
    log.info("job started");
    try {
      const handler = this.o.handlers[job.kind] as Handler | undefined;
      if (!handler) throw new Error(`No handler for ${job.kind}`);
      const out = await handler({
        job,
        workerId,
        signal: controller.signal,
        log,
        progress: (p) => {
          pending = { ...p, startedAt: p.startedAt ?? startedAt };
          if (progressTimer) return;
          const wait = Math.max(0, lastWrite + progressMs - Date.now());
          progressTimer = setTimeout(flush, wait);
        },
      });
      if (progressTimer) clearTimeout(progressTimer);
      flush();
      await writing;
      if (this.released.has(job.id)) return;
      if (!(out && "completed" in out)) {
        const ok = await complete(db, job.id, workerId, out && "result" in out ? out.result : undefined);
        if (!ok) log.warn("job finished but its lock was gone");
      }
      log.info({ duration_ms: Math.round(performance.now() - t0) }, "job succeeded");
    } catch (error) {
      if (progressTimer) clearTimeout(progressTimer);
      await writing;
      if (this.released.has(job.id)) return;
      const code = isJobError(error) ? error.code : "INTERNAL";
      const message = error instanceof Error ? error.message : String(error);
      const duration_ms = Math.round(performance.now() - t0);
      if (isJobError(error) && error.permanent) {
        await failNow(db, job.id, workerId, code, message).catch((e: unknown) => log.error({ err: e }, "failNow failed"));
        log.warn({ error_code: code, duration_ms, msg_detail: message }, "job failed permanently");
      } else {
        const status = await fail(db, job.id, workerId, code, message, {
          ...(isJobError(error) && error.retryAfterMs !== undefined ? { retryAfterMs: error.retryAfterMs } : {}),
        }).catch((e: unknown) => {
          log.error({ err: e }, "fail failed");
          return null;
        });
        if (!isJobError(error) || error.code === "INTERNAL") this.o.onUnexpectedError?.(error, job);
        const level = isJobError(error) ? "warn" : "error";
        log[level]({ error_code: code, duration_ms, status, ...(isJobError(error) ? { msg_detail: message } : { err: error }) }, "job failed");
      }
    } finally {
      clearInterval(heartbeatTimer);
      this.running.delete(job.id);
      resolveDone();
    }
  }
}
