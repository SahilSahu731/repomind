import os from "node:os";
import { z } from "zod";

/** Worker configuration (05 §19). Parsed once at startup so bad config fails fast. */

const bool = (fallback: "true" | "false") =>
  z
    .enum(["true", "false"])
    .default(fallback)
    .transform((value) => value === "true");
const positiveInt = z.coerce.number().int().positive();

export const workerEnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
    /** Git SHA or image tag, for logs, Sentry and worker_heartbeats. */
    REPOMIND_VERSION: z.string().min(1).default("dev"),
    WORKER_ID: z.string().min(1).default(os.hostname()),
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
    WORK_DIR: z.string().min(1).default("/tmp/repomind"),
    HEALTH_HOST: z.string().min(1).default("127.0.0.1"),
    HEALTH_PORT: z.coerce.number().int().min(0).max(65_535).default(8081),

    // Kill switches.
    ANALYSIS_ENABLED: bool("true"),
    PR_COMMENTS_ENABLED: bool("true"),
    SCHEDULER_ENABLED: bool("true"),

    // Postgres: a direct (session) connection for LISTEN and advisory locks.
    DATABASE_DIRECT_URL: z.url({ protocol: /^postgres(ql)?$/ }).optional(),

    // Artifact storage (R2, or MinIO through R2_ENDPOINT).
    R2_ACCOUNT_ID: z.string().min(1).optional(),
    R2_ENDPOINT: z.url().optional(),
    R2_ACCESS_KEY_ID: z.string().min(1).optional(),
    R2_SECRET_ACCESS_KEY: z.string().min(1).optional(),
    R2_PUBLIC_BUCKET: z.string().min(1).optional(),
    R2_PRIVATE_BUCKET: z.string().min(1).optional(),
    ARTIFACT_PUBLIC_BASE_URL: z.url().optional(),
    /** Local development only: keep graphs on disk instead of R2/MinIO (absolute path). */
    ARTIFACT_STORE_DIR: z.string().min(1).optional(),

    // GitHub App: installation tokens for private repos and quota-free public metadata.
    GITHUB_APP_ID: z.string().min(1).optional(),
    GITHUB_APP_PRIVATE_KEY: z.string().min(1).optional(),
    GITHUB_PUBLIC_INSTALLATION_ID: positiveInt.optional(),

    // Revalidating the web app's cache when a snapshot is ready.
    SITE_URL: z.url().optional(),
    INTERNAL_API_SECRET: z.string().min(32).optional(),

    SENTRY_DSN: z.url().optional(),

    // Optional overrides of 05 §9.6 (public on-demand column).
    LIMITS_TARBALL_MB: positiveInt.optional(),
    LIMITS_FILES: positiveInt.optional(),
    LIMITS_SOURCE_FILES: positiveInt.optional(),
    LIMITS_TIME_S: positiveInt.optional(),
    LIMITS_MEMORY_MB: positiveInt.optional(),
  })
  .superRefine((env, ctx) => {
    if (env.GITHUB_APP_ID && !env.GITHUB_APP_PRIVATE_KEY)
      ctx.addIssue({ code: "custom", path: ["GITHUB_APP_PRIVATE_KEY"], message: "required with GITHUB_APP_ID" });
    if (env.SITE_URL && !env.INTERNAL_API_SECRET)
      ctx.addIssue({ code: "custom", path: ["INTERNAL_API_SECRET"], message: "required with SITE_URL" });
  });

export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export function parseWorkerEnv(source: NodeJS.ProcessEnv): WorkerEnv {
  // dotenv-style files represent an unset value (KEY=) as an empty string.
  const configured = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ""));
  const parsed = workerEnvSchema.safeParse(configured);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("\n");
    throw new Error(`Invalid worker configuration:\n${issues}`);
  }
  return parsed.data;
}

/** What the worker needs to actually process jobs; reported all at once at startup. */
export function requireRuntimeEnv(env: WorkerEnv): void {
  if (env.ARTIFACT_STORE_DIR) {
    if (env.NODE_ENV === "production") throw new Error("ARTIFACT_STORE_DIR is for local development only");
    if (!env.DATABASE_DIRECT_URL) throw new Error("Missing worker configuration: DATABASE_DIRECT_URL");
    return;
  }
  const missing = [
    "DATABASE_DIRECT_URL",
    "R2_ACCESS_KEY_ID",
    "R2_SECRET_ACCESS_KEY",
    "R2_PUBLIC_BUCKET",
    "R2_PRIVATE_BUCKET",
    "ARTIFACT_PUBLIC_BASE_URL",
  ].filter((k) => !env[k as keyof WorkerEnv]);
  if (!env.R2_ACCOUNT_ID && !env.R2_ENDPOINT) missing.push("R2_ACCOUNT_ID or R2_ENDPOINT");
  if (missing.length > 0) throw new Error(`Missing worker configuration: ${missing.join(", ")}`);
}

/** Hosted limits (05 §9.6) for a repository, with env overrides for the on-demand column. */
export interface HostedLimits {
  tarballBytes: number;
  files: number;
  sourceFiles: number;
  timeMs: number;
  memoryMb: number;
}

export function hostedLimits(env: WorkerEnv, featured: boolean): HostedLimits {
  if (featured) return { tarballBytes: 500 * 2 ** 20, files: 150_000, sourceFiles: 60_000, timeMs: 600_000, memoryMb: 3072 };
  return {
    tarballBytes: (env.LIMITS_TARBALL_MB ?? 200) * 2 ** 20,
    files: env.LIMITS_FILES ?? 50_000,
    sourceFiles: env.LIMITS_SOURCE_FILES ?? 20_000,
    timeMs: (env.LIMITS_TIME_S ?? 180) * 1000,
    memoryMb: env.LIMITS_MEMORY_MB ?? 2048,
  };
}
