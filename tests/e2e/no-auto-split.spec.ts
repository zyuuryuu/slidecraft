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

test("`---` のない長い原稿: 編集画面の警告から「原稿を整形」へ進み、見出しごとに分かれる。キャンセルで元に戻る", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, `# 企画書\n\n## 背景\n\n${ITEMS}\n\n## 目的\n\n- 売上を増やす\n\n## 進め方\n\n- 小さく試す`);
  const tidy = async () => {
    await page.getByRole("button", { name: /詳細を見る/ }).click();
    await page.getByRole("button", { name: /原稿を整形/ }).click();
    await expect(page.locator(".cm-editor .cm-content")).toContainText("---");
  };
  await tidy();
  await page.getByRole("button", { name: "キャンセル", exact: true }).click();
  await expect(page.getByRole("dialog", { name: /^原稿入力/ })).toHaveCount(0);
  await tidy();
  await page.getByRole("button", { name: /スライドにする/ }).click();
  await expect(page.getByRole("dialog", { name: /^原稿入力/ })).toHaveCount(0);
  await page.getByRole("button", { name: /詳細を見る/ }).click();
  await expect(page.getByRole("button", { name: /^S2\s*本文が/ })).toBeVisible(); // 「背景」はまだ多い
  await expect(page.getByRole("button", { name: /原稿を整形/ })).toHaveCount(0);
});

test("HTML の書き出し: 文字が切れるスライドを知らせ、そのスライドへ移る", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, MD);
  await page.getByRole("button", { name: /📁 ファイル/ }).click();
  const html = page.getByRole("menuitem", { name: /HTML/ });
  await expect(html).toBeEnabled({ timeout: 10000 });
  const download = page.waitForEvent("download", { timeout: 25000 });
  await html.click();
  await download;
  await expect(page.getByText(/スライド 2 は文字が下にはみ出していて、書き出した HTML では途中で切れています/)).toBeVisible();
});
