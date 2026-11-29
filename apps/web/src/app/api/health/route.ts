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

export async function GET() {
  const isLocalWorkspace = shouldUseLocalWorkspaceDatabase();
  const [storage, rateLimit] = await Promise.all([
    inspectService(
      isLocalWorkspace ? "Local workspace" : "Supabase database",
      isLocalWorkspace
        ? "The development workspace file is readable"
        : "The primary workspace database",
      checkSupabaseDatabaseHealth
    ),
    checkRateLimiter(),
  ]);
  const services = [storage, rateLimit];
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
  };

  return NextResponse.json(
    { success: status !== "outage", data: snapshot },
    {
      status: status === "outage" ? 503 : 200,
      headers: { "Cache-Control": "no-store, max-age=0" },
    }
  );
}
