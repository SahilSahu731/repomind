import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";

// S07: route protection, the login page, and the account API, signed out.

for (const path of ["/dashboard", "/settings"]) {
  test(`${path} sends signed-out visitors to login and back`, async ({ page }) => {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`/login\\?callbackUrl=${encodeURIComponent(path).replace(/[%]/g, "%")}`));
    await expect(page.getByRole("button", { name: "Continue with GitHub" })).toBeVisible();
  });
}

test("account API refuses signed-out calls with UNAUTHORIZED", async ({ request }) => {
  const res = await request.delete("/-/api/v1/me");
  expect(res.status()).toBe(401);
  expect((await res.json()).error.code).toBe("UNAUTHORIZED");
});

for (const theme of ["light", "dark"] as const) {
  test(`login page passes axe (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "rm-theme", value: theme, url: baseURL! }]);
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/-/terms");
    await expectNoSeriousA11yViolations(page);
  });
}

test("login shows a plain message for each error code", async ({ page }) => {
  for (const [code, text] of [
    ["AccessDenied", /declined/],
    ["OAuthCallback", /couldn’t finish/],
    ["Configuration", /temporarily unavailable/],
    ["SessionRequired", /sign in to continue/],
    ["Whatever", /didn’t complete/],
  ] as const) {
    await page.goto(`/login?error=${code}`);
    await expect(page.getByRole("alert").filter({ hasText: text })).toBeVisible();
  }
});

test("login works at phone width", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await context.newPage();
  await page.goto("/login");
  const button = page.getByRole("button", { name: "Continue with GitHub" });
  await expect(button).toBeVisible();
  expect((await button.boundingBox())!.width).toBeLessThanOrEqual(360);
  await expectNoSeriousA11yViolations(page);
  await context.close();
});

test("map pages show Sign in, never redirect", async ({ page }) => {
  const res = await page.goto("/e2e-org/missing");
  expect(res?.status()).toBe(200);
  await expect(page).toHaveURL(/\/e2e-org\/missing$/);
  await expect(page.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", /\/login\?callbackUrl=%2Fe2e-org%2Fmissing/);
});
