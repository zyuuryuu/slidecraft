/**
 * #992 — フォームの「スライドの設定」を押すと、プレビューの配置まで変わる。Markdown への書き戻しと理由の文言は
 * tests/slide-settings-992.test.ts・tests/slide-settings-form-992.test.tsx。ここは実際のテンプレートでの配線を見る。
 */
import { test, expect, type Page } from "@playwright/test";
import { seedDeck } from "./_seed";

const TABLE = "| 項目 | 値 |\n|---|---|\n| 売上 | 120 |\n| 原価 | 80 |";
const DECK = `# 表紙\n\n---\n\n# 実績\n\n- 売上が伸びた\n- 原価が下がった\n\n${TABLE}\n\n---\n\n# 一言\n\n続けることが力になる\n\n---\n\n# まとめ\n\n- 終わり`;

const select = (page: Page, title: string) => page.getByText(title, { exact: true }).first().click();
const settings = (page: Page) => page.locator('[data-section="settings"]');
const openSettings = (page: Page) => settings(page).locator("> button").click();

test("並べ方を選ぶと Markdown とレイアウトが変わり、戻すと元どおりになる", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, DECK);
  await select(page, "実績");
  const md = page.locator("textarea.resize-none");
  const view = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await view("Markdown");
  const before = await md.inputValue();
  await view("フォーム");
  await openSettings(page);
  await settings(page).getByRole("button", { name: "本文の下に配置" }).click();
  await view("Markdown");
  await expect(md).toHaveValue(/<!-- arrange: stack -->/);
  await view("フォーム");
  // 使っているので、開き直しても開いている
  await expect(settings(page).getByRole("button", { name: "本文の下に配置" })).toHaveAttribute("aria-pressed", "true");
  await settings(page).getByRole("button", { name: "自動（通常は横に並べる）" }).click();
  await view("Markdown");
  await expect(md).toHaveValue(before);
});

test("ノートに打った --- は、Markdown に切り替えて戻ってもノートのまま残る", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, DECK);
  await select(page, "一言");
  await openSettings(page);
  await settings(page).locator("textarea").fill("前半\n---\n後半");
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  await expect(page.locator("textarea.resize-none")).toHaveValue(/<!-- note -->\n前半\n\\---\n後半/);
  await page.getByRole("button", { name: "フォーム", exact: true }).click();
  await expect(settings(page).locator("textarea")).toHaveValue("前半\n---\n後半");
});

test("列の幅を打つと原稿に幅が付き、消すと元どおりになる（ADR-0056）", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, "# 表紙\n\n---\n\n# 受付の時間\n\n<!-- col -->\n- 予約は画面から\n\n<!-- col -->\n" + TABLE + "\n\n---\n\n# まとめ\n\n- 終わり");
  await select(page, "受付の時間");
  const md = page.locator("textarea.resize-none");
  const view = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await view("Markdown");
  const before = await md.inputValue();
  await view("フォーム");
  await openSettings(page);
  const width = (n: number) => settings(page).getByLabel(`列 ${n}`);
  await width(1).click();
  await page.keyboard.type("30");
  await expect(width(1)).toBeFocused();
  await expect(width(2)).toHaveAttribute("placeholder", "70");
  await view("Markdown");
  await expect(md).toHaveValue(/<!-- col width=30% -->/);
  await view("フォーム");
  await width(1).fill("");
  await view("Markdown");
  await expect(md).toHaveValue(before);
});
