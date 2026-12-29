/** #1068 — グラフのデータをフォームの升目で直すと、プレビューのグラフと Markdown に出る（実際のブラウザ）。 */
import { test, expect, type Page } from "@playwright/test";
import { seedDeck } from "./_seed";

const DECK = "# 表紙\n\n---\n\n# 売上の推移\n\n```diagram\ntype: xychart\ntitle: 売上の推移（億円）\nnodes: []\nxychart:\n  labels: true\n  highlight: [2024]\n  categories: [2022, 2023, 2024]\n  series:\n    - { kind: bar, name: 国内, values: [120, 135, 150] }\n    - { kind: bar, name: 海外, values: [40, 62, 88] }\n```\n\n---\n\n# 位置づけ\n\n```diagram\ntype: scatter\nnodes: []\nscatter:\n  xlabel: 価格\n  ylabel: 満足度\n  series:\n    - name: 当社\n      points:\n        - { label: 標準, x: 10, y: 70, size: 30 }\n        - { label: 上位, x: 25, y: 85, size: 12 }\n```\n\n---\n\n# まとめ\n\n- 終わり";
const cell = (page: Page, r: number, c: number) => page.locator(`[data-cell="${r},${c}"]`);

test("棒グラフのデータと項目名を升目で直す", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, DECK);
  await page.getByText("売上の推移", { exact: true }).first().click();
  await cell(page, 3, 1).fill("165");
  await page.keyboard.press("Enter");
  await expect(page.locator("svg text", { hasText: /^165$/ }).first()).toBeVisible();
  await cell(page, 3, 0).fill("2024 見込");
  await cell(page, 1, 2).fill("四十");
  await expect(page.getByRole("alert")).toContainText("数値を入力してください");
  await expect(cell(page, 1, 2)).toHaveValue("四十");
  await cell(page, 1, 2).fill("４１");
  await page.getByRole("button", { name: "項目: ＋下" }).click();
  await expect(cell(page, 2, 0)).toBeFocused();
  await page.keyboard.type("2022 下期");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-bar.png` });
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  const md = await page.locator("textarea.resize-none:not([data-cell])").inputValue();
  for (const part of ["2022 下期", "2024 見込", "165", "41", "labels: true"]) expect(md).toContain(part);
  expect(md.match(/2024 見込/g)).toHaveLength(2); // 強調の指定も新しい名前を指す
});

test("散布図の点と系列名を直す", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, DECK);
  await page.getByText("位置づけ", { exact: true }).first().click();
  await cell(page, 1, 0).fill("標準プラン");
  await expect(page.locator("svg text", { hasText: "標準プラン" }).first()).toBeVisible();
  await page.getByLabel("系列の名前").fill("自社");
  await expect(cell(page, 0, 3)).toHaveValue("大きさ");
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}-scatter.png` });
});
