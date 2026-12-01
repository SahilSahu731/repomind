export type HealthState = "operational" | "degraded" | "outage";
export type ServiceHealthState = HealthState | "disabled";

export interface ServiceHealth {
  name: string;
  state: ServiceHealthState;
  detail: string;
  latencyMs: number | null;
}

export interface HealthSnapshot {
  status: HealthState;
  timestamp: string;
  uptimeSeconds: number;
  environment: "development" | "test" | "production";
  runtime: {
    storage: "local-file" | "supabase";
    rateLimit: "memory" | "upstash";
  };
  services: ServiceHealth[];
  /** Present when DATABASE_URL is configured (RM-0510, 08 §5). */
  worker?: {
    /** Seconds since the freshest worker heartbeat; null when none in the last hour. Alert > 120. */
    heartbeatAgeSeconds: number | null;
    workers: number;
    runningJobs: number;
  };
  queue?: {
    /** Oldest runnable queued job (s). Alert > 3,600. */
    oldestQueuedSeconds: number;
    /** Oldest runnable job at priority ≥ 80 (s). Alert > 300. */
    oldestUrgentQueuedSeconds: number;
    ready: number;
    running: number;
  };
}

export interface HealthApiResponse {
  success: boolean;
  data: HealthSnapshot;
}
