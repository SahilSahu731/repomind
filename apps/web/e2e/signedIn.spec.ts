import { expect, test } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { expectNoSeriousA11yViolations } from "./axe";

// Signed-in pages. The e2e server has no database, so this is also the outage case: the dashboard
// must still open with what the session knows.

test.beforeEach(async ({ context, baseURL }) => {
  const token = { id: "00000000-0000-4000-8000-000000000001", githubUserId: "1", name: "Test Person", sub: "1" };
  const value = await encode({ secret: process.env.NEXTAUTH_SECRET ?? "e2e-only-nextauth-secret-that-is-long-enough-123", token });
  await context.addCookies([{ name: "next-auth.session-token", value, url: baseURL!, httpOnly: true }]);
});

test("the dashboard opens while the database is down", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hi, Test.");
  await expectNoSeriousA11yViolations(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await expectNoSeriousA11yViolations(page);
  const widest = await page.evaluate(() => Math.max(...[...document.querySelectorAll("main *")].map((n) => n.getBoundingClientRect().right)));
  expect(widest).toBeLessThanOrEqual(375);
});

test("settings open on the asked tab", async ({ page }) => {
  await page.goto("/settings?tab=appearance");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expectNoSeriousA11yViolations(page);
});

test("account data still refuses to answer from the session alone", async ({ context }) => {
  expect((await context.request.delete("/-/api/v1/me")).status()).toBeGreaterThanOrEqual(500);
});

test("the account menu opens settings from a public page", async ({ page }) => {
  await page.goto("/explore");
  await page.getByRole("button", { name: "Account menu for Test Person" }).click();
  await page.getByRole("menuitem", { name: "Settings" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page).toHaveURL(/\/dashboard$/);
});
