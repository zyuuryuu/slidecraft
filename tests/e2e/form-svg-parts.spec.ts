/** ADR-0044 D5 — ```layout の図の文字と部品をフォームで直すと、プレビューと Markdown に出る（実際のブラウザ）。 */
import { test, expect } from "@playwright/test";
import { seedDeck } from "./_seed";

const DECK = '# 表紙\n\n---\n\n# 中心と周り\n\n```layout\n<svg viewBox="0 0 1000 420">\n  <line x1="320" y1="90" x2="430" y2="160" stroke="var(--accent1)" stroke-width="3"/>\n  <rect x="60" y="30" width="260" height="110" rx="10" fill="color-mix(in srgb, var(--accent1) 12%, white)"/>\n  <circle cx="500" cy="210" r="90" fill="var(--accent1)"/>\n  <text x="500" y="210" text-anchor="middle" dominant-baseline="middle" font-size="30" font-weight="bold">会員証</text>\n  <text x="190" y="78" text-anchor="middle" font-size="24" font-weight="bold">買い物<tspan x="190" dy="32" font-size="19" font-weight="normal">ポイントで払う</tspan></text>\n</svg>\n```\n\n---\n\n# まとめ\n\n- 終わり';

test("図の文字・色・矢印・大きさを直す", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, DECK);
  await page.getByText("中心と周り", { exact: true }).first().click();
  await page.getByLabel("図の文字").first().fill("アプリ");
  await expect(page.locator("svg text", { hasText: "アプリ" }).first()).toBeVisible();
  await page.getByText("図の部品（6 個）").click();
  await page.getByText("線 1", { exact: true }).click();
  await page.getByLabel("終わり").selectOption({ label: "矢印" });
  await expect(page.locator("svg polygon").first()).toBeAttached();
  await page.getByText("円 1", { exact: true }).click();
  await page.getByLabel("半径").fill("100");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: /塗りの色/ }).first().click();
  await page.getByRole("button", { name: "アクセント 2", exact: true }).click();
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-svg.png` });
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  const md = await page.locator("textarea.resize-none:not([data-cell])").inputValue();
  for (const part of ["アプリ", 'marker-end="arrow"', '<circle cx="500" cy="210" r="100" fill="var(--accent2)"/>']) expect(md).toContain(part);
});
