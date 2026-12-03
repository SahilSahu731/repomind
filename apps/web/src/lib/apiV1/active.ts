import { getRateLimitRedis } from "@/lib/ratelimit";

/**
 * Concurrent new analyses per requester (05 §9.5): 2 per IP when signed out, 5 per signed-in user.
 * We keep only the job ids each requester started (never the IP in the database). Whether
 * a job is still active is read from the queue, so finished jobs free their slot right away.
 */

export const CONCURRENT_LIMITS = { anon: 2, user: 5 } as const;

/** Ids older than this are dropped even if nobody looked: no job runs this long (05 §9.6). */
const TTL_SECONDS = 3600;
const MAX_IDS = 50;

export interface ActiveAnalyses {
  list(key: string): Promise<string[]>;
  add(key: string, jobId: string): Promise<void>;
  remove(key: string, jobIds: readonly string[]): Promise<void>;
}

/** One process only; for development, tests, and when Upstash is down. */
export function memoryActiveAnalyses(now: () => number = Date.now): ActiveAnalyses {
  const sets = new Map<string, Map<string, number>>();
  const live = (key: string): Map<string, number> | undefined => {
    const set = sets.get(key);
    if (!set) return undefined;
    const cutoff = now() - TTL_SECONDS * 1000;
    for (const [id, at] of set) if (at < cutoff) set.delete(id);
    if (set.size === 0) sets.delete(key);
    return sets.get(key);
  };
  return {
    list: async (key) => [...(live(key)?.keys() ?? [])],
    add: async (key, jobId) => {
      if (sets.size > 20_000) sets.clear();
      let set = live(key);
      if (!set) sets.set(key, (set = new Map()));
      set.set(jobId, now());
      while (set.size > MAX_IDS) set.delete(set.keys().next().value!);
    },
    remove: async (key, jobIds) => {
      const set = sets.get(key);
      for (const id of jobIds) set?.delete(id);
    },
  };
}

const fallback = memoryActiveAnalyses();
const redisKey = (key: string): string => `rl:v1:active:${key}`;

/** Upstash set per requester, with the memory fallback. */
export const activeAnalyses: ActiveAnalyses = {
  async list(key) {
    const redis = getRateLimitRedis();
    if (!redis) return fallback.list(key);
    try {
      return (await redis.smembers(redisKey(key))).map(String).slice(0, MAX_IDS);
    } catch {
      return fallback.list(key);
    }
  },
  async add(key, jobId) {
    const redis = getRateLimitRedis();
    if (!redis) return fallback.add(key, jobId);
    try {
      await redis.sadd(redisKey(key), jobId);
      await redis.expire(redisKey(key), TTL_SECONDS);
    } catch {
      await fallback.add(key, jobId);
    }
  },
  async remove(key, jobIds) {
    if (jobIds.length === 0) return;
    const redis = getRateLimitRedis();
    if (!redis) return fallback.remove(key, jobIds);
    try {
      await redis.srem(redisKey(key), ...jobIds);
    } catch {
      await fallback.remove(key, jobIds);
    }
  },
};
