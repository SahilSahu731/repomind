import { expect, test } from "@playwright/test";

// RM-0602: every GitHub URL shape maps to a RepoMind route (05 §10).
const R = "/rm-e2e-owner/rm-e2e.repo";

test("repo, tree, blob and commit shapes render the map shell", async ({ page }) => {
  await page.goto(R);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("rm-e2e.repo");

  await page.goto(`${R}/tree/feature/with/slash/src%20dir`);
  await expect(page.locator("[data-kind=tree]")).toContainText("feature/with/slash/src dir");

  await page.goto(`${R}/blob/main/docs/caf%C3%A9%20menu.md`);
  await expect(page.locator("[data-kind=blob]")).toContainText("café menu.md");

  await page.goto(`${R}/commit/0123456789abcdef0123456789abcdef01234567`);
  await expect(page.locator("[data-kind=commit]")).toContainText("0123456");
});

test("invalid names and SHAs are 404, broken encodings are 400", async ({ request }) => {
  expect((await request.get("/bad_owner/repo")).status()).toBe(404);
  expect((await request.get(`/-lead/repo`)).status()).toBe(404);
  expect((await request.get(`${R}/commit/not-a-sha`)).status()).toBe(404);
  expect((await request.get(`${R}/tree/%E0%A4%A`)).status()).toBe(400);
});

test("one segment goes to GitHub, our pages stay ours", async ({ request }) => {
  const owner = await request.get("/vercel", { maxRedirects: 0 });
  expect(owner.status()).toBe(307);
  expect(owner.headers().location).toBe("https://github.com/vercel");
  expect((await request.get("/about", { maxRedirects: 0 })).status()).toBe(200);

  const dash = await request.get("/-/test", { maxRedirects: 0 });
  expect(dash.headers().location).toBe("https://github.com/-/test");
  expect((await request.get("/-/ui", { maxRedirects: 0 })).status()).toBe(200);
});

test("public API v1 answers with the JSON envelope", async ({ request }) => {
  const bad = await request.get("/-/api/v1/repos/bad_owner/x");
  expect(bad.status()).toBe(400);
  expect(await bad.json()).toMatchObject({ success: false, error: { code: "INVALID_REPO_URL" } });
  const job = await request.get("/-/api/v1/jobs/not-a-uuid");
  expect((await job.json()).success).toBe(false);
});
