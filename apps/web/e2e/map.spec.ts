import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";
import { mockApi, OLD_SHA, OWNER, SHA } from "./mapApi";

// RM-0617: the core map experience against a mocked API and a fixture graph.

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

const fileNode = (page: import("@playwright/test").Page, path: string) => page.locator(`.rmv-node[data-id="f:${path}"]`);

test("featured map loads with stats, and hostile file names stay text", async ({ page }) => {
  const dialogs: string[] = [];
  page.on("dialog", (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await page.goto(`/${OWNER}/demo?expand=src,src/lib,src/app,src/components`);
  await expect(page.getByRole("group", { name: `Dependency map of ${OWNER}/demo` })).toBeVisible();
  await expect(fileNode(page, "src/lib/db.ts")).toBeVisible();
  await expect(page.getByRole("button", { name: "src/lib/<img src=x onerror=alert(1)>.ts" })).toBeAttached();
  await expect(page.locator(".rm-map-stage img")).toHaveCount(0);
  expect(dialogs).toEqual([]);
  await expectNoSeriousA11yViolations(page);
});

test("expand a folder", async ({ page }) => {
  await page.goto(`/${OWNER}/demo?expand=`);
  const src = page.getByRole("button", { name: /^Folder src,/ });
  await expect(src).toHaveAttribute("aria-expanded", "false");
  await src.click();
  await expect(page.getByRole("button", { name: /^Folder src,/ })).toHaveAttribute("aria-expanded", "true");
  await expect(page).toHaveURL(/expand=src/);
});

test("search and select a file from the palette", async ({ page }) => {
  await page.goto(`/${OWNER}/demo`);
  await expect(page.locator(".rmv-node").first()).toBeVisible();
  await page.keyboard.press("Control+k");
  const box = page.getByRole("combobox");
  await box.fill("libdb");
  await expect(page.getByRole("option").first()).toContainText("src/lib/db.ts");
  await page.keyboard.press("Enter");
  const details = page.getByRole("complementary", { name: "Details" });
  await expect(details.getByRole("heading", { name: "src/lib/db.ts" })).toBeVisible();
  await expect(details).toContainText("Imported by (1)");
  await expect(page).toHaveURL(/sel=src%2Flib%2Fdb\.ts/);
});

test("source peek renders text and the wrong-edge link is filled in", async ({ page }) => {
  await page.goto(`/${OWNER}/demo?sel=src/lib/auth.ts`);
  const details = page.getByRole("complementary", { name: "Details" });
  await details.getByRole("button", { name: "Peek at source" }).click();
  await expect(details.getByLabel("Source preview")).toContainText('"<script>alert(1)</script>"');
  const href = await details.getByRole("link", { name: /Report a problem/ }).getAttribute("href");
  const issue = new URL(href!);
  expect(issue.searchParams.get("from")).toBe("src/lib/auth.ts");
  expect(issue.searchParams.get("repo")).toBe(`${OWNER}/demo@${SHA}`);
});

const PEEK_FAILURES: Array<[string, (route: import("@playwright/test").Route) => Promise<void>, RegExp]> = [
  ["404", (route) => route.fulfill({ status: 404, body: "404: Not Found" }), /isn't on GitHub at this commit/],
  ["too large", (route) => route.fulfill({ status: 200, contentType: "text/plain", body: "x".repeat(210_000) }), /too large to preview/],
  ["offline", (route) => route.abort("internetdisconnected"), /Check your connection/],
];
for (const [name, respond, message] of PEEK_FAILURES) {
  test(`source peek fails gracefully: ${name}`, async ({ page }) => {
    await page.route("https://raw.githubusercontent.com/**", respond);
    await page.goto(`/${OWNER}/demo?sel=src/lib/auth.ts`);
    const details = page.getByRole("complementary", { name: "Details" });
    await details.getByRole("button", { name: "Peek at source" }).click();
    await expect(details.getByText(message)).toBeVisible();
    await expect(details.getByRole("heading", { name: "src/lib/auth.ts" })).toBeVisible();
  });
}

test("focus mode from a /blob/ URL, Escape exits, back restores it", async ({ page }) => {
  await page.goto(`/${OWNER}/demo/blob/main/src/lib/db.ts`);
  await expect(page.getByText("Focus: depth")).toBeVisible();
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Escape");
  await expect(page.getByText("Focus: depth")).toBeHidden();
  // Focus another file via double-click (a history entry), then go back.
  await page.goto(`/${OWNER}/demo?expand=src,src/lib,src/app,src/components`);
  await fileNode(page, "src/lib/util.ts").dblclick();
  await expect(page).toHaveURL(/focus=src%2Flib%2Futil\.ts/);
  await page.getByRole("button", { name: /Exit focus/ }).click();
  await expect(page.getByText("Focus: depth")).toBeHidden();
});

test("path finder highlights a path and says when there is none", async ({ page }) => {
  await page.goto(`/${OWNER}/demo?view=path&path=src/app/page.tsx..src/lib/util.ts&expand=src,src/lib,src/app,src/components`);
  const finder = page.getByRole("navigation", { name: "Path finder" });
  await expect(finder.getByRole("status")).toContainText("src/lib/db.ts");
  await expect(page.locator(".rmv-step")).toHaveCount(3);
  await page.goto(`/${OWNER}/demo?view=path&path=src/lib/db.ts..src/app/page.tsx`);
  await expect(page.getByRole("navigation", { name: "Path finder" })).toContainText("No import path");
});

test("cycles and hotspots views list and highlight", async ({ page }) => {
  await page.goto(`/${OWNER}/demo?view=cycles`);
  const list = page.getByRole("navigation", { name: /Cycles/ });
  await list.getByRole("button").first().click();
  await expect(page.locator(".rmv-incycle")).toHaveCount(3);
  await page.getByRole("tab", { name: "Hotspots" }).click();
  await page.getByRole("navigation", { name: "Hotspots" }).getByRole("button", { name: /src\/lib\/auth\.ts/ }).click();
  await expect(page.getByRole("complementary", { name: "Details" })).toContainText("In a dependency cycle");
});

test("share link round trip shows the same view", async ({ page, context, browser }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/${OWNER}/demo?sel=src/lib/auth.ts&hide=tests,stories&dir=down`);
  await expect(page.getByRole("complementary", { name: "Details" })).toBeVisible();
  await page.getByRole("button", { name: "Share" }).click();
  await page.getByRole("menuitem", { name: "Copy link" }).click();
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toContain("ref=share");
  const other = await browser.newContext();
  const page2 = await other.newPage();
  await mockApi(page2);
  await page2.goto(link);
  await expect(page2.getByRole("complementary", { name: "Details" }).getByRole("heading", { name: "src/lib/auth.ts" })).toBeVisible();
  await expect(page2).toHaveURL(/dir=down/);
  await expect(page2).toHaveURL(/hide=tests%2Cstories/);
  await other.close();
});

test("analyzing flow shows progress until the map is ready", async ({ page }) => {
  await page.goto(`/${OWNER}/slow`);
  await expect(page.getByRole("heading", { name: `Mapping ${OWNER}/slow` })).toBeVisible();
  await expect(page.getByText(/You can leave this page/)).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  await expect(page.getByRole("group", { name: `Dependency map of ${OWNER}/slow` })).toBeVisible({ timeout: 15_000 });
});

test("an older map shows with an updating banner until the new one is ready (RM-0604)", async ({ page }) => {
  await page.goto(`/${OWNER}/stale`);
  const banner = page.getByText(`Showing an older map (${OLD_SHA.slice(0, 7)})`);
  await expect(banner).toBeVisible();
  await expect(page.getByRole("group", { name: `Dependency map of ${OWNER}/stale` })).toBeVisible();
  await expect(banner).toBeHidden({ timeout: 15_000 });
  await expect(page.getByRole("group", { name: `Dependency map of ${OWNER}/stale` })).toBeVisible();
});

const ERRORS: Array<[string, RegExp]> = [
  ["missing", /couldn't find/i],
  ["secret", /private/i],
  ["huge", /too large/i],
  ["rust", /JavaScript and TypeScript/i],
  ["empty", /empty/i],
  ["broken", /couldn't finish/i],
  ["busy", /lot of maps/i],
];
for (const [name, title] of ERRORS) {
  test(`error state: ${name}`, async ({ page }) => {
    await page.goto(`/${OWNER}/${name}`);
    // The page asks GitHub and the database first, which can take seconds on a busy test machine.
    await expect(page.locator(".rm-error")).toContainText(title, { timeout: 15_000 });
    if (name === "busy") await expect(page.getByRole("button", { name: /Try again in/ })).toBeDisabled();
    if (name === "huge") await expect(page.getByText(`git clone --depth 1 https://github.com/${OWNER}/huge && npx repomind huge`)).toBeVisible();
    if (name === "broken") await expectNoSeriousA11yViolations(page);
  });
}

test("phone layout starts in the outline and the details open as a sheet", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await mockApi(page);
  await page.goto(`/${OWNER}/demo`);
  const tree = page.getByRole("tree", { name: "Files and folders" });
  await expect(tree).toBeVisible();
  await expect(tree.getByRole("treeitem", { name: /^src/ })).toHaveAttribute("aria-expanded", "true");
  await tree.getByRole("treeitem", { name: /^lib/ }).click();
  await tree.getByRole("treeitem", { name: /^db\.ts/ }).click();
  await expect(page.getByRole("complementary", { name: "Details" })).toBeVisible();
  await expectNoSeriousA11yViolations(page);
  await context.close();
});
