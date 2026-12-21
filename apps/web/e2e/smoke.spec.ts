import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";

test("home returns 200 and renders", async ({ page }) => {
  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Your agent writes the code");
  await expect(page.getByRole("search")).toBeVisible();
  await expect(page.getByRole("link", { name: /star on github/i })).toBeAttached();
});

test("home has no serious accessibility violations", async ({ page }) => {
  await page.goto("/");
  await expectNoSeriousA11yViolations(page, { reload: true });
});

test("health endpoint responds", async ({ request }) => {
  const response = await request.get("/api/health");
  expect([200, 503]).toContain(response.status());
  expect((await response.json()) as { data: unknown }).toHaveProperty("data");
});
