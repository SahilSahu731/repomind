import { expect, test } from "@playwright/test";
import { expectNoSeriousA11yViolations } from "./axe";

// RM-0601: the primitives showcase passes axe in both themes, and keyboard behaviour works.
for (const theme of ["light", "dark"] as const) {
  test(`ui showcase has no serious a11y violations (${theme})`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: "rm-theme", value: theme, url: baseURL! }]);
    await page.goto("/-/ui");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expectNoSeriousA11yViolations(page);
  });
}

test("dialog traps focus and closes on Escape", async ({ page }) => {
  await page.goto("/-/ui");
  await page.getByRole("button", { name: "Open dialog" }).click();
  const dialog = page.getByRole("dialog", { name: "Share this map" });
  await expect(dialog).toBeVisible();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Tab");
    await expect(dialog.locator(":focus")).toHaveCount(1);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

test("menu opens, arrows move, Escape returns focus", async ({ page }) => {
  await page.goto("/-/ui");
  const trigger = page.getByRole("button", { name: "Account", exact: true });
  await trigger.click();
  await expect(page.getByRole("menuitem", { name: "Settings" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("menuitem", { name: "Sign out" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});

test("tabs and command list respond to the keyboard", async ({ page }) => {
  await page.goto("/-/ui");
  await page.getByRole("tab", { name: "Trace" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Cycles" })).toHaveAttribute("aria-selected", "true");
  const box = page.getByRole("combobox");
  await box.fill("fit");
  await expect(page.getByRole("option")).toHaveCount(1);
});
