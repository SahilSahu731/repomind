import { z } from "zod";
import { PHASE_PRODUCTION_BUILD } from "next/constants";

const optionalString = (minimumLength = 1) =>
  z.preprocess(
    (value) => value === "" ? undefined : value,
    z.string().min(minimumLength).optional(),
  );

const optionalPositiveInteger = z.preprocess(
  (value) => value === "" || value === undefined ? undefined : value,
  z.coerce.number().int().positive().optional(),
);

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),

    // GitHub App
    GITHUB_CLIENT_ID: z.string().min(1),
    GITHUB_CLIENT_SECRET: z.string().min(1),
    GITHUB_APP_ID: optionalPositiveInteger,
    GITHUB_APP_SLUG: optionalString(),
    GITHUB_APP_PRIVATE_KEY: optionalString(),
    GITHUB_WEBHOOK_SECRET: optionalString(16),

    // Auth + encryption
    NEXTAUTH_SECRET: z.string().min(32),
    SERVER_ENCRYPTION_KEY: optionalString(32),
    NEXTAUTH_URL: z.string().url(),
    NEXT_PUBLIC_SITE_URL: z.string().url().optional(),

    // Pooled (transaction-mode) Postgres for the new schema (05 §6.4); see packages/db.
    DATABASE_URL: optionalString(),

    // Worker → web: POST /api/internal/revalidate (05 §7.2 step 9).
    INTERNAL_API_SECRET: optionalString(32),

    // Optional distributed API rate limiting
    UPSTASH_REDIS_REST_URL: z.string().url().optional(),
    UPSTASH_REDIS_REST_TOKEN: z.string().optional(),

    // Monitoring/support
    SENTRY_DSN: z.string().optional(),
    NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),

    NEXT_PUBLIC_SUPPORT_EMAIL: z
      .string()
      .email()
      .optional(),
    // Footer social links (RM-0801); a link shows only when its URL is set.
    NEXT_PUBLIC_SOCIAL_X: z.string().url().optional(),
    NEXT_PUBLIC_SOCIAL_BLUESKY: z.string().url().optional(),

    RESEND_API_KEY: z.string().optional(),
  })
  .superRefine((values, context) => {
    if (process.env.NEXT_PHASE === PHASE_PRODUCTION_BUILD) return;

    if (values.NODE_ENV !== "production") return;

    if (!values.DATABASE_URL) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["DATABASE_URL"],
        message: "Required in production: sign-in and maps need the database",
      });
    }

    if (!values.SERVER_ENCRYPTION_KEY) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["SERVER_ENCRYPTION_KEY"],
        message: "A separate server encryption key is required in production",
      });
    }

    // URL fields already carry a validation issue when malformed.
    if (!URL.canParse(values.NEXTAUTH_URL)) return;
    const authUrl = new URL(values.NEXTAUTH_URL);

    const isLoopbackOrigin = [
      "localhost",
      "127.0.0.1",
      "[::1]",
    ].includes(authUrl.hostname);

    const isHostedDeployment = process.env.VERCEL === "1";

    if (
      (isHostedDeployment && isLoopbackOrigin) ||
      (!isLoopbackOrigin && authUrl.protocol !== "https:")
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["NEXTAUTH_URL"],
        message:
          "Non-local production authentication requires the canonical HTTPS site origin",
      });
    }

    if (values.NEXT_PUBLIC_SITE_URL && URL.canParse(values.NEXT_PUBLIC_SITE_URL)) {
      const siteUrl = new URL(values.NEXT_PUBLIC_SITE_URL);

      if (siteUrl.origin !== authUrl.origin) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["NEXT_PUBLIC_SITE_URL"],
          message:
            "Must use the same production origin as NEXTAUTH_URL",
        });
      }
    }
  });

// dotenv represents an unset optional entry (KEY=) as an empty string.
const configured = Object.fromEntries(
  Object.entries(process.env).filter(([, value]) => value !== ""),
);
const parsed = envSchema.safeParse(configured);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map(
      (issue) =>
        `${issue.path.join(".")}: ${issue.message}`,
    )
    .join("\n");

  throw new Error(
    `Invalid environment configuration:\n${issues}`,
  );
}

export const env = parsed.data;
