import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Fails the test on serious or critical WCAG 2.2 AA violations (06 §11). */
export async function expectNoSeriousA11yViolations(page: Page, options: { reload?: boolean } = {}): Promise<void> {
  // Looping demos fade lines in and out; with reduced motion they show their settled state. Scripts
  // read the setting once, so this reloads: only for pages the test hasn't interacted with.
  if (options.reload) {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload();
  }
  // Let entrance animations settle, or axe measures half-faded text.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations !== Infinity)
        .map((a) => a.finished.catch(() => undefined))
    )
  );
  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.help}\n${v.nodes.map((n) => `${n.html.slice(0, 160)} ${n.any[0]?.message ?? ""}`).join("\n")}`)).toEqual([]);
}
