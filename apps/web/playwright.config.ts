import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PORT ?? 3100);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  // PLAYWRIGHT_CHANNEL=chrome uses an installed Google Chrome instead of the bundled Chromium.
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {}),
      },
    },
  ],
  webServer: {
    command: `pnpm exec next start --port ${port}`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      NEXTAUTH_URL: `http://localhost:${port}`,
      NEXT_PUBLIC_SITE_URL: `http://localhost:${port}`,
      NEXTAUTH_SECRET: process.env.NEXTAUTH_SECRET ?? "e2e-only-nextauth-secret-that-is-long-enough-123",
      GITHUB_CLIENT_ID: process.env.GITHUB_CLIENT_ID ?? "e2e-client-id",
      GITHUB_CLIENT_SECRET: process.env.GITHUB_CLIENT_SECRET ?? "e2e-client-secret",
      // Production mode requires a database URL; nothing listens here, so queries fail fast.
      DATABASE_URL: process.env.DATABASE_URL ?? "postgres://e2e:e2e@127.0.0.1:1/e2e",
      // Map pages leave status to the browser, where map.spec.ts mocks /-/api/v1.
      REPOMIND_E2E_MOCK_API: "1",
      SERVER_ENCRYPTION_KEY:
        process.env.SERVER_ENCRYPTION_KEY ?? "e2e-only-encryption-key-that-is-long-enough-123",
    },
  },
});
