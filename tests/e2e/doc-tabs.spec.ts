/** doc-tabs.spec.ts — 資料のタブ: 1 つでも出る。「＋」で空の資料、「×」で閉じる。幅が足りなくても「＋」と前のタブは見える。 */
import { test, expect } from "@playwright/test";
import { seedDeck } from "./_seed";
import { lowContrast, smallTargets } from "./_ux-probes";

test("＋ opens the start screen in a new tab, a tab goes back, × closes; the last one leaves an empty deck", async ({ page }) => {
  await page.goto("/");
  const tabs = page.getByTestId("doc-tabs"), each = tabs.locator("[data-doc-tab]"), start = page.getByTestId("start-screen");
  await expect(each).toHaveText(["無題"]); // no × : there is nothing to close
  await seedDeck(page);
  await expect(each).toHaveText(["移行計画レビュー×"]);
  await tabs.getByRole("button", { name: "新しい資料" }).click();
  await expect(each).toHaveText(["移行計画レビュー×", "無題×"]);
  await expect(start).toBeVisible();
  await tabs.getByRole("button", { name: "移行計画レビュー", exact: true }).click();
  await expect(page.locator("[data-slide-idx]")).toHaveCount(5);
  await tabs.getByRole("button", { name: "「無題」を閉じる" }).click();
  await tabs.getByRole("button", { name: "「移行計画レビュー」を閉じる" }).click();
  await page.getByRole("dialog", { name: "「移行計画レビュー」の変更を保存しますか？" }).getByRole("button", { name: "保存しない" }).click(); // unsaved: it asks
  await expect(each).toHaveText(["無題"]);
  await expect(start).toBeVisible();
});

test("many tabs in a narrow window: ＋ and the tab in front stay in view; sizes and contrast hold", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 720 });
  await page.goto("/");
  const tabs = page.getByTestId("doc-tabs"), plus = tabs.getByRole("button", { name: "新しい資料" });
  for (let i = 0; i < 12; i++) await plus.click();
  await expect(plus).toBeInViewport({ ratio: 1 });
  await expect(tabs.locator('[aria-current="true"]')).toBeInViewport({ ratio: 1 });
  expect(await smallTargets(tabs)).toEqual([]);
  for (const theme of ["dark", "light", "modern"]) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect.poll(() => lowContrast(tabs), { message: theme }).toEqual([]);
  }
});
