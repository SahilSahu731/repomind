import { createServer, type Server } from "node:http";
import { removeWorkerHeartbeat, writeWorkerHeartbeat, type Db } from "@repomind/db";
import type { Logger } from "pino";

/** The worker_heartbeats row (every 10 s) and the container health check on 127.0.0.1:8081/healthz (05 §7.1). */

export interface Liveness {
  /** Last successful heartbeat write, or null before the first one. */
  lastBeatAt(): number | null;
  stop(): Promise<void>;
}

export function startHeartbeat(input: {
  db: Db;
  workerId: string;
  version: string;
  runningJobs: () => number;
  log: Logger;
  intervalMs?: number;
}): Liveness {
  const startedAt = new Date();
  let last: number | null = null;
  const beat = async () => {
    try {
      await writeWorkerHeartbeat(input.db, {
        workerId: input.workerId,
        version: input.version,
        startedAt,
        runningJobs: input.runningJobs(),
      });
      last = Date.now();
    } catch (error) {
      input.log.warn({ err: error }, "worker heartbeat failed");
    }
  };
  void beat();
  const timer = setInterval(() => void beat(), input.intervalMs ?? 10_000);
  return {
    lastBeatAt: () => last,
    async stop() {
      clearInterval(timer);
      await removeWorkerHeartbeat(input.db, input.workerId).catch(() => undefined);
    },
  };
}

/** 200 while the database heartbeat is fresh (< 60 s), 503 otherwise. */
export function startHealthServer(input: {
  host: string;
  port: number;
  workerId: string;
  version: string;
  liveness: Liveness;
  runningJobs: () => number;
  maxAgeMs?: number;
}): Promise<Server> {
  const server = createServer((req, res) => {
    if (req.method !== "GET" || req.url !== "/healthz") {
      res.writeHead(404).end();
      return;
    }
    const last = input.liveness.lastBeatAt();
    const ageMs = last === null ? null : Date.now() - last;
    const ok = ageMs !== null && ageMs < (input.maxAgeMs ?? 60_000);
    res.writeHead(ok ? 200 : 503, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ ok, workerId: input.workerId, version: input.version, runningJobs: input.runningJobs(), heartbeatAgeMs: ageMs }));
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(input.port, input.host, () => resolve(server));
  });
}
