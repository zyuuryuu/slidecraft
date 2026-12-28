/**
 * no-auto-split.spec.ts — 本文が枠に入りきらなくても、画面がスライドを足さず、編集画面の課題の一覧で知らせる（ADR-0053）。
 */
import { test, expect } from "@playwright/test";
import { seedDeck } from "./_seed";

const ITEMS = Array.from({ length: 60 }, (_, i) => `- 項目${i + 1}番の短い説明`).join("\n");
const MD = `# 表紙\n\n---\n\n# 詰め込み\n\n${ITEMS}\n\n---\n\n# まとめ\n\n- 次の一歩`;

test("入りきらない本文: スライドは 3 枚のまま、最後の項目も描かれ、編集画面に警告が出る", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, MD);
  await expect(page.getByText("（続き）")).toHaveCount(0);
  await expect(page.getByText("項目60番の短い説明").first()).toBeAttached();
  await page.getByRole("button", { name: /詳細を見る/ }).click();
  await expect(page.getByRole("button", { name: /^S2\s*本文が/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^S4/ })).toHaveCount(0);
});
