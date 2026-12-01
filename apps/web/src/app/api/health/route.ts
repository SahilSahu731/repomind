import { checkSupabaseDatabaseHealth } from "@/lib/supabaseDb";
import { shouldUseLocalWorkspaceDatabase } from "@/lib/runtimeMode";
import { env } from "@/lib/env";
import type {
  HealthSnapshot,
  HealthState,
  ServiceHealth,
} from "@/types/health";
import { getRateLimitRedis } from "@/lib/ratelimit";
import { NextResponse } from "next/server";
import { listWorkers, oldestQueuedSeconds, PRIORITY, queueDepth } from "@repomind/db";
import { getRepomindDb } from "@/lib/repomindDb";

export const dynamic = "force-dynamic";

async function inspectService(
  name: string,
  detail: string,
  check: () => Promise<unknown>
): Promise<ServiceHealth> {
  const startedAt = performance.now();

  try {
    await check();
    return {
      name,
      state: "operational",
      detail,
      latencyMs: Math.round(performance.now() - startedAt),
    };
  } catch {
    return {
      name,
      state: "outage",
      detail: `${detail} did not respond to the health probe.`,
      latencyMs: Math.round(performance.now() - startedAt),
    };
  }
}

async function checkRateLimiter(): Promise<ServiceHealth> {
  const redis = getRateLimitRedis();
  if (!redis) {
    return {
      name: "Rate limiting",
      state: "degraded",
      detail: "Using per-instance memory limits; limits are not shared across servers.",
      latencyMs: null,
    };
  }

  return inspectService("Rate limiting", "The shared Upstash limiter", () => redis.ping());
}

const WORKER_STALE_SECONDS = 120;

/** Worker heartbeat and queue backlog from the new schema (RM-0510); also exercises pooled mode (RM-0403). */
async function inspectPipeline(): Promise<{
  services: ServiceHealth[];
  worker?: HealthSnapshot["worker"];
  queue?: HealthSnapshot["queue"];
}> {
  const handle = getRepomindDb();
  if (!handle) return { services: [] };
  const startedAt = performance.now();
  try {
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 3_000));
    const [workers, depth, oldest, urgent] = await Promise.race([
      Promise.all([
        listWorkers(handle.db),
        queueDepth(handle.db),
        oldestQueuedSeconds(handle.db, 0),
        oldestQueuedSeconds(handle.db, PRIORITY.PR_REVIEW),
      ]),
      timeout,
    ]);
    const latencyMs = Math.round(performance.now() - startedAt);
    const age = workers.length > 0 ? Math.min(...workers.map((w) => w.ageSeconds)) : null;
    const alive = age !== null && age <= WORKER_STALE_SECONDS;
    const backlog = urgent > 300 || oldest > 3_600;
    return {
      services: [
        {
          name: "Analysis worker",
          state: alive ? "operational" : "degraded",
          detail: alive ? `${workers.length} worker(s) reporting` : "No worker heartbeat in the last 2 minutes; new maps are delayed.",
          latencyMs,
        },
        {
          name: "Analysis queue",
          state: backlog ? "degraded" : "operational",
          detail: backlog ? "Analyses are waiting longer than usual." : "Analyses are starting on time.",
          latencyMs,
        },
      ],
      worker: { heartbeatAgeSeconds: age, workers: workers.length, runningJobs: workers.reduce((n, w) => n + w.runningJobs, 0) },
      queue: {
        oldestQueuedSeconds: oldest,
        oldestUrgentQueuedSeconds: urgent,
        ready: depth.reduce((n, d) => n + d.ready, 0),
        running: depth.reduce((n, d) => n + d.running, 0),
      },
    };
  } catch {
    return {
      services: [
        {
          name: "Analysis database",
          state: "outage",
          detail: "The analysis database did not respond to the health probe.",
          latencyMs: Math.round(performance.now() - startedAt),
        },
      ],
    };
  }
}

/**
 * `?require=worker` answers 503 when no worker has reported for 2 minutes: point the worker uptime
 * monitor there (08 §5). Without it, a stopped worker shows as degraded and the site stays 200.
 */
export async function GET(request: Request) {
  const requireWorker = new URL(request.url).searchParams.get("require") === "worker";
  const isLocalWorkspace = shouldUseLocalWorkspaceDatabase();
  const [storage, rateLimit, pipeline] = await Promise.all([
    inspectService(
      isLocalWorkspace ? "Local workspace" : "Supabase database",
      isLocalWorkspace
        ? "The development workspace file is readable"
        : "The primary workspace database",
      checkSupabaseDatabaseHealth
    ),
    checkRateLimiter(),
    inspectPipeline(),
  ]);
  const services = [storage, rateLimit, ...pipeline.services];
  const status: HealthState = services.some((service) => service.state === "outage")
    ? "outage"
    : services.some((service) => service.state === "degraded")
      ? "degraded"
      : "operational";
  const snapshot: HealthSnapshot = {
    status,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    environment: env.NODE_ENV,
    runtime: {
      storage: isLocalWorkspace ? "local-file" : "supabase",
      rateLimit: getRateLimitRedis() ? "upstash" : "memory",
    },
    services,
    ...(pipeline.worker ? { worker: pipeline.worker } : {}),
    ...(pipeline.queue ? { queue: pipeline.queue } : {}),
  };
  const workerDown =
    requireWorker &&
    (!pipeline.worker || pipeline.worker.heartbeatAgeSeconds === null || pipeline.worker.heartbeatAgeSeconds > WORKER_STALE_SECONDS);

  return NextResponse.json(
    { success: status !== "outage" && !workerDown, data: snapshot },
    {
      status: status === "outage" || workerDown ? 503 : 200,
      headers: { "Cache-Control": "no-store, max-age=0" },
    }
  );
}
