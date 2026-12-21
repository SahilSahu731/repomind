import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { env } from "@/lib/env";

const redisUrl = env.UPSTASH_REDIS_REST_URL ?? "";
const redisToken = env.UPSTASH_REDIS_REST_TOKEN ?? "";

const redis =
  redisUrl && redisToken
    ? new Redis({
        url: redisUrl,
        token: redisToken,
      })
    : null;

const globalLimiter =
  redis !== null
    ? new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(100, "1 m"),
        prefix: "ratelimit:global",
      })
    : null;

/** The shared Upstash client, or null when rate limiting runs in memory. */
export function getRateLimitRedis(): Redis | null {
  return redis;
}

interface MemoryWindow {
  count: number;
  resetsAt: number;
}

const memoryWindows = new Map<string, MemoryWindow>();
const maxMemoryWindows = 10_000;
let warnedAboutMemoryFallback = false;

function limitInMemory(key: string, maximum: number, windowMs: number): boolean {
  const now = Date.now();
  const existing = memoryWindows.get(key);

  if (!existing || existing.resetsAt <= now) {
    if (memoryWindows.size >= maxMemoryWindows) {
      for (const [storedKey, window] of memoryWindows) {
        if (window.resetsAt <= now) memoryWindows.delete(storedKey);
      }

      if (memoryWindows.size >= maxMemoryWindows) {
        const oldestKey = memoryWindows.keys().next().value;
        if (typeof oldestKey === "string") memoryWindows.delete(oldestKey);
      }
    }

    memoryWindows.set(key, { count: 1, resetsAt: now + windowMs });
    return true;
  }

  if (existing.count >= maximum) {
    return false;
  }

  existing.count += 1;
  memoryWindows.set(key, existing);
  return true;
}

function announceMemoryFallback(reason: "not configured" | "unavailable" = "not configured"): void {
  if (warnedAboutMemoryFallback) return;
  console.warn(
    `Upstash rate limiting is ${reason}; using a single-instance in-memory limiter.`
  );
  warnedAboutMemoryFallback = true;
}

export async function limitGlobal(identifier: string): Promise<boolean> {
  if (!globalLimiter) {
    announceMemoryFallback();
    return limitInMemory(`global:${identifier}`, 100, 60 * 1000);
  }

  try {
    const result = await globalLimiter.limit(identifier);
    return result.success;
  } catch {
    announceMemoryFallback("unavailable");
    return limitInMemory(`global:${identifier}`, 100, 60 * 1000);
  }
}
