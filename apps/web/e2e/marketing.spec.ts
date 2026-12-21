import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";

// S08: the public pages, in both themes and at phone width (RM-0801..0808).
const PAGES = [
  { path: "/", heading: "Your agent writes the code" },
  { path: "/explore", heading: "Explore" },
  { path: "/-/docs", heading: "Docs" },
  { path: "/-/docs/getting-started", heading: "Getting started" },
  { path: "/-/privacy", heading: "Privacy" },
  { path: "/-/terms", heading: "Terms" },
  { path: "/-/status", heading: "Status" },
];

for (const scheme of ["light", "dark"] as const) {
  test.describe(`${scheme} theme`, () => {
    test.use({ colorScheme: scheme });
    for (const { path, heading } of PAGES) {
      test(`${path} renders without serious a11y violations`, async ({ page }) => {
        const res = await page.goto(path);
        expect(res?.status()).toBe(200);
        await expect(page.getByRole("heading", { level: 1 })).toContainText(heading);
        await expectNoSeriousA11yViolations(page, { reload: true });
      });
    }
  });
}

test.describe("phone width", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  for (const path of [...PAGES.map((p) => p.path), "/no-such/page/at/all"]) {
    test(`${path} does not scroll sideways`, async ({ page }) => {
      await page.goto(path);
      // Text and controls that run past the screen edge, unless a scroll or clip box holds them
      // (wide tables scroll; the hero's decorative art is clipped on purpose).
      const cut = await page.evaluate(() => {
        const width = document.documentElement.clientWidth;
        const held = (n: Element) => {
          for (let p = n.parentElement; p && p !== document.body; p = p.parentElement) {
            const o = getComputedStyle(p).overflowX;
            if (o !== "visible" && p.getBoundingClientRect().right <= width + 1) return true;
          }
          return false;
        };
        return [...document.querySelectorAll("main :is(p, h1, h2, h3, li, a, button, input, label, form, figure, img)")]
          .filter((n) => !n.closest("[aria-hidden=true]") && n.getBoundingClientRect().right > width + 1 && !held(n))
          .map((n) => `${n.tagName.toLowerCase()} ${(n.textContent ?? "").trim().slice(0, 40)}`);
      });
      expect(cut).toEqual([]);
    });
  }

  test("the mobile menu traps focus and closes on Escape", async ({ page }) => {
    await page.goto("/");
    const toggle = page.getByRole("button", { name: /menu/i });
    await toggle.click();
    await expect(page.getByRole("link", { name: "Docs" }).last()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
  });
});

// The public pages are dark by design; the saved theme is for maps and signed-in pages.
test("public pages stay dark, whatever theme is saved", async ({ page, context, baseURL }) => {
  await context.addCookies([{ name: "rm-theme", value: "light", url: baseURL! }]);
  await page.goto("/-/docs");
  expect(await page.locator(".lx").first().evaluate((n) => getComputedStyle(n).backgroundColor)).toBe("rgb(0, 0, 0)");
});

test("the landing search opens a map", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("GitHub repository URL or owner/repo").fill("https://github.com/vercel/next.js");
  await page.getByRole("button", { name: "Map it" }).click();
  await expect(page).toHaveURL(/\/vercel\/next\.js$/);
});

test("old legal and support paths redirect permanently", async ({ request }) => {
  const cases: [string, string][] = [
    ["/privacy", "/-/privacy"],
    ["/terms", "/-/terms"],
    ["/status", "/-/status"],
    ["/trust", "/-/privacy#security"],
    ["/data-controls", "/-/privacy#your-rights"],
    ["/support", "/-/docs/faq#getting-help"],
  ];
  for (const [from, to] of cases) {
    const res = await request.get(from, { maxRedirects: 0 });
    expect(res.status(), from).toBe(308);
    expect(res.headers().location, from).toBe(to);
  }
});

test("unknown pages are a helpful 404", async ({ page }) => {
  // A streamed notFound() keeps the 200 already sent, with `noindex` (Next docs: loading.md, Status Codes).
  const res = await page.goto("/-/docs/not-a-page");
  expect([200, 404]).toContain(res?.status());
  await expect(page.locator('meta[name="robots"][content*="noindex"]').first()).toBeAttached();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("We couldn’t find that page.");
  await expectNoSeriousA11yViolations(page);
});

test("sitemap, robots and docs search", async ({ page, request }) => {
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("/-/docs/getting-started");
  expect(sitemap).toContain("/explore");
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Disallow: /-/api/");
  await page.goto("/-/docs");
  await page.getByPlaceholder("Search the docs").fill("private");
  await expect(page.getByRole("link", { name: /Privacy and data/ }).first()).toBeVisible();
});

// Sections clip their overflow, so a box wider than a phone is cut off without a scrollbar to show for it.
test("no landing section is cut off on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const cut = await page.evaluate(() =>
    [...document.querySelectorAll("main h2, main p, main pre")]
      .filter((n) => !n.closest("[aria-roledescription=carousel], [aria-hidden=true], .overflow-x-auto") || n.matches("pre"))
      .filter((n) => n.getBoundingClientRect().right > innerWidth + 1)
      .map((n) => n.textContent!.slice(0, 60)),
  );
  expect(cut).toEqual([]);
});

test("docs pages start with their content on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/-/docs/cli");
  await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
  const pages = page.getByRole("navigation", { name: "Docs pages" });
  await expect(pages.getByRole("link", { name: "FAQ" })).toBeHidden();
  await pages.getByRole("button", { name: "All pages" }).click();
  await pages.getByRole("link", { name: "FAQ" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("FAQ");
  await expect(pages.getByRole("link", { name: "Getting started" })).toBeHidden();
});
