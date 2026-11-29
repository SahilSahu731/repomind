import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";

test("home returns 200 and renders", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("RepoMind is being rebuilt");
  await expect(page.getByRole("link", { name: /follow progress on github/i })).toBeVisible();
});

test("home has no serious accessibility violations", async ({ page }) => {
  await page.goto("/");
  await expectNoSeriousA11yViolations(page);
});

test("health endpoint responds", async ({ request }) => {
  const response = await request.get("/api/health");
  expect([200, 503]).toContain(response.status());
  expect((await response.json()) as { data: unknown }).toHaveProperty("data");
});
