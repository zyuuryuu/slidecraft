/** 図の向きと箱の色をフォームで変えると、プレビューの図に出る（実際のブラウザ）。 */
import { test, expect } from "@playwright/test";
import { seedDeck } from "./_seed";

const DECK = "# 表紙\n\n---\n\n# 受付の流れ\n\n```mermaid\nflowchart LR\n  A[受付] --> B[審査]\n  B -->|合格| C[登録]\n```\n\n---\n\n# まとめ\n\n- 終わり";

test("図の向きと、箱の塗りを変える", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, DECK);
  await page.getByText("受付の流れ", { exact: true }).first().click();
  await page.getByLabel("図の向き").selectOption("TB");
  await page.getByRole("button", { name: /^箱の書式/ }).click();
  await page.getByLabel(/^塗り/).fill("#ff9966");
  await expect(page.locator('svg [fill="#FF9966"]').first()).toBeVisible();
  await page.getByRole("button", { name: /^線の書式/ }).click();
  await page.getByLabel("矢じり").uncheck();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-looks.png` });
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  const md = await page.locator("textarea.resize-none:not([data-cell])").inputValue();
  for (const part of ["direction: TB", "#FF9966", "arrow: false"]) expect(md).toContain(part);
});
