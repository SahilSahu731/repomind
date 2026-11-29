import os from "node:os";
import { z } from "zod";

/** Worker configuration (05 §19). Parsed once at startup so bad config fails fast. */
export const workerEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  WORKER_ID: z.string().min(1).default(os.hostname()),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
  WORK_DIR: z.string().min(1).default("/tmp/repomind"),
  ANALYSIS_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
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
