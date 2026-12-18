import { expect, test, type Page } from "@playwright/test";
import type { RepoGraph } from "@repomind/core/graph";
import { renderBadge, renderEmbedSvg } from "@repomind/render";
import { expectNoSeriousA11yViolations } from "./axe";
import { fixtureGraph, mockApi, OWNER } from "./mapApi";

// S09: the embed builder, and embeds as a browser sees them (RM-0904, RM-0906).

const HEADERS = { "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'", "x-content-type-options": "nosniff" };

/** Stands in for the endpoints, with the real renderer. Returns the requested addresses. */
async function mockEmbeds(page: Page, state: () => "ready" | "pending" = () => "ready"): Promise<string[]> {
  const asked: string[] = [];
  await page.route(/\/(embed|badge)\.svg/, async (route) => {
    const url = new URL(route.request().url());
    asked.push(url.pathname + url.search);
    const body = url.pathname.endsWith("badge.svg")
      ? renderBadge({ value: url.searchParams.get("metric") ?? "view map" })
      : (await renderEmbedSvg(fixtureGraph() as unknown as RepoGraph, { theme: (url.searchParams.get("theme") ?? "auto") as "light", width: Number(url.searchParams.get("width") ?? 800) }))!;
    await route.fulfill({ status: 200, contentType: "image/svg+xml", headers: { ...HEADERS, "x-repomind-state": state() }, body });
  });
  return asked;
}

test("build an embed and copy each snippet", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const asked = await mockEmbeds(page);
  await page.goto(`/${OWNER}/demo/embed`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Add it to your README");
  const preview = page.getByTestId("map-preview");
  await expect(preview).toBeVisible();
  expect(await preview.evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBe(800);

  await page.getByLabel("Folder", { exact: true }).fill("src/lib");
  await page.getByLabel("Width in pixels").fill("600");
  await page.getByLabel("Tests").uncheck();
  await expect.poll(() => asked.at(-1)).toContain("width=600&focus=src%2Flib&hide=stories%2Cconfig");
  await page.getByRole("button", { name: "GitHub dark" }).click();
  await expect.poll(() => asked.at(-1)).toContain("theme=dark");

  const copied = async () => {
    await page.getByRole("button", { name: "Copy" }).click();
    await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
    return page.evaluate(() => navigator.clipboard.readText());
  };
  const html = await copied();
  expect(html).toContain("<picture>");
  expect(html).toContain("embed.svg?theme=dark&amp;width=600&amp;focus=src%2Flib");
  await page.getByRole("tab", { name: "Markdown" }).click();
  expect(await copied()).toMatch(/^\[!\[Architecture map of e2e-org\/demo\]\(http.*\/embed\.svg\?width=600.*\)\]\(http.*\?ref=embed\)$/);
  await page.getByRole("tab", { name: "Badge" }).click();
  await page.getByLabel("Shows").selectOption("cycles");
  expect(await copied()).toContain("/badge.svg?metric=cycles");
});

test("a wrong option is explained and never reaches the snippet", async ({ page }) => {
  await mockEmbeds(page);
  await page.goto(`/${OWNER}/demo/embed`);
  await page.getByLabel("Folder", { exact: true }).fill("../secret");
  await expect(page.getByRole("alert").filter({ hasText: "focus must be a folder path" })).toBeVisible();
  await expect(page.locator(".rm-embed-code")).not.toContainText("secret");
});

test("the preview updates by itself when the first map is ready", async ({ page }) => {
  let state: "ready" | "pending" = "pending";
  await mockEmbeds(page, () => state);
  await page.goto(`/${OWNER}/demo/embed`);
  await expect(page.getByRole("status").filter({ hasText: "first map is being made" })).toBeVisible();
  state = "ready";
  await expect(page.getByText("first map is being made")).toHaveCount(0, { timeout: 10_000 });
});

test("the builder is accessible and fits a phone", async ({ page }) => {
  await mockEmbeds(page);
  for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    await page.goto(`/${OWNER}/demo/embed`);
    await expect(page.getByTestId("map-preview")).toBeVisible();
    await expectNoSeriousA11yViolations(page);
    expect(await page.evaluate(() => Math.max(...[...document.querySelectorAll("main *")].filter((n) => !n.closest("pre")).map((n) => n.getBoundingClientRect().right)) - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test("the share menu links to the builder", async ({ page }) => {
  await mockApi(page);
  await mockEmbeds(page);
  await page.goto(`/${OWNER}/demo`);
  await page.getByRole("button", { name: "Share" }).click();
  await page.getByRole("menuitem", { name: "Add to your README" }).click();
  await expect(page).toHaveURL(`/${OWNER}/demo/embed`);
});

test("the real endpoints answer with a locked-down SVG, even without a database", async ({ request }) => {
  for (const path of ["embed.svg", "badge.svg"]) {
    const res = await request.get(`/${OWNER}/demo/${path}`);
    expect(res.status(), path).toBe(503);
    const headers = res.headersArray().filter((h) => h.name.toLowerCase() === "content-security-policy");
    expect(headers.map((h) => h.value), path).toEqual([HEADERS["content-security-policy"]]);
    expect(res.headers()["content-type"]).toContain("image/svg+xml");
    expect(res.headers()["x-content-type-options"]).toContain("nosniff");
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(await res.text()).toMatch(/^<svg /);
  }
  expect((await request.get(`/${OWNER}/demo/embed.svg?width=1`)).status()).toBe(400);
  const thumbnail = await request.get("/-/api/v1/snapshots/11111111-1111-4111-8111-111111111111/thumbnail");
  expect(thumbnail.headers()["content-security-policy"]).toBe(HEADERS["content-security-policy"]);
  // Pages keep the site's own policy.
  expect((await request.get(`/${OWNER}/demo/embed`)).headers()["content-security-policy"]).toContain("default-src 'self'");
});

// No CSP here on purpose: the SVG has to be harmless by itself.
test("hostile file names run nothing when the SVG is opened directly", async ({ page }) => {
  const evil = [
    "<script>alert(1)</script>",
    "</text></svg><script>alert(2)</script>",
    "<img src=x onerror=alert(3)>",
    "\"' onload=\"alert(4)",
    "</style><script>alert(5)</script>",
    "<![CDATA[<script>alert(6)</script>]]>",
    "&#60;script&#62;alert(7)&#60;/script&#62;",
    "x".repeat(500),
    "a\u0000\u0008‮b",
  ];
  const graph = fixtureGraph() as unknown as RepoGraph;
  const files = evil.flatMap((name) => [`${name}/${name}.ts`, `src/${name}.ts`]);
  const hostile: RepoGraph = {
    ...graph,
    files: files.map((path) => ({ path, lang: "ts", kind: "source", loc: 1, bytes: 1, flags: 1 })),
    edges: files.slice(1).map((_, i) => [i, i + 1, 1]),
    packageEdges: [],
    entryPoints: [],
    cycles: [],
  };
  const ran: string[] = [];
  page.on("dialog", (d) => {
    ran.push(d.message());
    void d.dismiss();
  });
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  for (const options of [{}, { depth: 1 }, { theme: "dark" as const, title: evil[0]!, footer: evil[1]! }]) {
    const body = (await renderEmbedSvg(hostile, options))!;
    await page.route("**/hostile.svg", (route) => route.fulfill({ status: 200, contentType: "image/svg+xml", body }));
    await page.goto("/hostile.svg");
    expect(await page.evaluate(() => [document.documentElement.tagName, document.querySelectorAll("script, img, foreignObject, parsererror").length])).toEqual(["svg", 0]);
    await page.unroute("**/hostile.svg");
  }
  await page.waitForTimeout(300);
  expect(ran).toEqual([]);
  expect(requests.filter((u) => !u.endsWith("/hostile.svg") && !u.endsWith("/favicon.ico"))).toEqual([]);
});
