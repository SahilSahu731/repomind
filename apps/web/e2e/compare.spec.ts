import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { mockApi, OLD_SHA, OWNER, SHA } from "./mapApi";

// RM-1204: compare two refs, and public pull requests, as structure diffs.

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test("compare two tags: summary, problems, change list, and the map in diff mode", async ({ page }) => {
  await page.goto(`/${OWNER}/evolving/compare/v1...main`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("v1");
  const summary = page.getByRole("list", { name: "Summary" });
  await expect(summary).toContainText("1 problem");
  await expect(summary).toContainText("1 file added");
  await expect(summary).toContainText("1 file removed");

  const changes = page.getByRole("navigation", { name: "Changes" });
  await expect(changes.getByRole("heading", { name: /Problems introduced/ })).toBeVisible();
  await expect(changes.getByRole("button", { name: /New import cycle/ })).toBeVisible();
  await expect(changes).not.toContainText("repomind_");
  await expect(changes.getByRole("button", { name: "src/components/Nav.tsx Added · 10 lines" })).toBeVisible();
  await expect(changes.getByRole("button", { name: "src/lib/legacy.ts Removed" })).toBeVisible();
  await expect(changes.getByRole("button", { name: /src\/lib\/util\.ts → src\/lib\/auth\.ts/ })).toBeVisible();

  // The map is the head, with the changes marked; picking a change selects it there.
  const map = page.locator("#cmp-map");
  await expect(map.locator(".rmv-node").first()).toBeVisible();
  await changes.getByRole("button", { name: "src/components/Nav.tsx Added · 10 lines" }).click();
  await expect(map.locator('.rmv-node[data-id="f:src/components/Nav.tsx"]')).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Details" }).getByRole("heading", { name: "src/components/Nav.tsx" })).toBeVisible();
  await expectNoSeriousA11yViolations(page);
});

test("copy as Markdown gives a summary that can go in a pull request", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/${OWNER}/evolving/compare/v1...main`);
  await page.getByRole("button", { name: "Copy as Markdown" }).click();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain("### Structure changes since `v1`");
  expect(text).toContain("`src/components/Nav.tsx`");
  expect(text).toContain("```mermaid");
  expect(text).toMatch(/\[Explore on RepoMind\]\(http.*\/compare\/v1\.\.\.main\?ref=md\)/);
});

test("swap sides, and the compare form", async ({ page }) => {
  await page.goto(`/${OWNER}/evolving/compare/v1...main`);
  await page.getByRole("link", { name: "Swap sides" }).click();
  await expect(page).toHaveURL(`/${OWNER}/evolving/compare/main...v1`);
  await expect(page.getByRole("list", { name: "Summary" })).toContainText("1 cycle resolved");

  await page.goto(`/${OWNER}/evolving/compare`);
  await page.getByLabel("Compare with").fill("feature/a b");
  await page.getByRole("button", { name: "Compare" }).click();
  await expect(page.locator(".rm-cmp-problem")).toContainText("branch, tag or commit");
  await page.getByLabel("Base").fill("v1");
  await page.getByLabel("Compare with").fill("release/2.0");
  await page.getByRole("button", { name: "Compare" }).click();
  await expect(page).toHaveURL(`/${OWNER}/evolving/compare/v1...release/2.0`);
  await expectNoSeriousA11yViolations(page);
});

test("a ref that doesn't exist is said plainly, per side", async ({ page }) => {
  await page.goto(`/${OWNER}/evolving/compare/v1...nope`);
  await expect(page.locator(".rm-cmp-wait [role=status]")).toHaveText("One side couldn't be mapped.");
  await expect(page.locator(".rm-cmp-side").nth(1)).toContainText("GitHub doesn't know this branch, tag or commit.");
});

test("two names for one commit say so", async ({ page }) => {
  await page.goto(`/${OWNER}/demo/compare/main...dev`);
  await expect(page.locator(".rm-cmp-empty")).toContainText("are the same commit");
});

test("bad compare addresses are 404s", async ({ request }) => {
  for (const spec of ["a....b", "..%2F..%2Fetc", "-x...main"]) expect((await request.get(`/${OWNER}/demo/compare/${spec}`)).status(), spec).toBe(404);
});

test("a public pull request, measured from where its branch started", async ({ page }) => {
  await page.goto(`/${OWNER}/evolving/pull/7`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Move auth into its own module");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("#7");
  await expect(page.getByText(`(${OLD_SHA.slice(0, 7)})`)).toBeVisible();
  await expect(page.getByRole("list", { name: "Summary" })).toContainText("1 problem");
  await expect(page.getByRole("link", { name: "Full map" })).toHaveAttribute("href", `/${OWNER}/evolving/commit/${SHA}`);
  await expect(page.getByRole("link", { name: "View on GitHub" })).toHaveAttribute("href", `https://github.com/${OWNER}/evolving/pull/7`);
});

test("a pull request that can't be found says why, without naming anything", async ({ page }) => {
  const res = await page.goto(`/${OWNER}/evolving/pull/8`);
  expect([200, 404]).toContain(res?.status());
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/can.t be mapped|couldn.t find/);
});

test("the compare page works on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/${OWNER}/evolving/compare/v1...main`);
  await expect(page.getByRole("navigation", { name: "Changes" })).toBeVisible();
  const widest = await page.evaluate(() => Math.max(...[...document.querySelectorAll(".rm-cmp-head *, .rm-cmp-chips *, .rm-cmp-list *")].map((n) => n.getBoundingClientRect().right)));
  expect(widest).toBeLessThanOrEqual(375);
  await expectNoSeriousA11yViolations(page);
});
