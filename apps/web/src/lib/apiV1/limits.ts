import { Ratelimit } from "@upstash/ratelimit";
import { getRateLimitRedis } from "@/lib/ratelimit";

/** Rate-limit buckets (05 §9.5) on Upstash, with a single-instance memory fallback. */

export type Bucket = "read" | "poll" | "analysisAnon" | "analysisUser" | "embedStart" | "embedDraw";

export const BUCKETS: Record<Bucket, { limit: number; windowMs: number; window: `${number} ${"m" | "h"}` }> = {
  read: { limit: 600, windowMs: 60_000, window: "1 m" },
  poll: { limit: 120, windowMs: 60_000, window: "1 m" },
  analysisAnon: { limit: 10, windowMs: 3_600_000, window: "1 h" },
  analysisUser: { limit: 60, windowMs: 3_600_000, window: "1 h" },
  // Embeds of repositories without a map yet. GitHub's image proxy asks for many readers from few addresses.
  // Pictures not drawn yet (each option set is its own picture); cached ones aren't counted.
  embedDraw: { limit: 300, windowMs: 60_000, window: "1 m" },
  embedStart: { limit: 300, windowMs: 3_600_000, window: "1 h" },
};

export interface LimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  /** Epoch ms when the window resets. */
  reset: number;
}

export type Limiter = (bucket: Bucket, key: string) => Promise<LimitResult>;

/** Fixed-window counter for one process; used in development and when Upstash is down. */
export function memoryLimiter(now: () => number = Date.now): Limiter {
  const windows = new Map<string, { count: number; reset: number }>();
  return async (bucket, key) => {
    const { limit, windowMs } = BUCKETS[bucket];
    const id = `${bucket}:${key}`;
    const t = now();
    let w = windows.get(id);
    if (!w || w.reset <= t) {
      if (windows.size > 20_000) windows.clear();
      w = { count: 0, reset: t + windowMs };
      windows.set(id, w);
    }
    w.count += 1;
    return { success: w.count <= limit, limit, remaining: Math.max(0, limit - w.count), reset: w.reset };
  };
}

const fallback = memoryLimiter();
const upstash = new Map<Bucket, Ratelimit>();

export const limit: Limiter = async (bucket, key) => {
  const redis = getRateLimitRedis();
  if (!redis) return fallback(bucket, key);
  let rl = upstash.get(bucket);
  if (!rl) {
    const b = BUCKETS[bucket];
    rl = new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(b.limit, b.window), prefix: `rl:v1:${bucket}` });
    upstash.set(bucket, rl);
  }
  try {
    const r = await rl.limit(key);
    return { success: r.success, limit: r.limit, remaining: r.remaining, reset: r.reset };
  } catch {
    return fallback(bucket, key);
  }
};

/** `RateLimit-*` headers, plus `Retry-After` when limited (05 §9.1). */
export function limitHeaders(r: LimitResult, now = Date.now()): Record<string, string> {
  const seconds = Math.max(0, Math.ceil((r.reset - now) / 1000));
  return {
    "RateLimit-Limit": String(r.limit),
    "RateLimit-Remaining": String(r.remaining),
    "RateLimit-Reset": String(seconds),
    ...(r.success ? {} : { "Retry-After": String(Math.max(1, seconds)) }),
  };
}

export function clientIp(req: Request): string {
  return req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}
