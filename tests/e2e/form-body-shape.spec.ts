/**
 * 印（<!-- kpi --> など）の無い本文を、フォームの分かれた欄で直す。実際のキー操作で、打っている欄が途中で
 * 入れ替わらず、プレビューと Markdown に反映されること（jsdom では確かめられない部分）。
 */
import { test, expect, type Page } from "@playwright/test";

const MD = `# 宿題

- 田中：日程案を展開
- 佐藤：項目を棚卸し

---

# 進め方

1. 登録する
  - ボタンを押す
2. 頼む
  - 原稿を渡す

---

# 議事録

### 決定
- 定例は水曜

### 数字
- 売上：4.2億円（前年比 +12%）
- 粗利率：31.5%
`;

async function openDeck(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "原稿を貼り付け" }).click();
  const editor = page.locator("[role=dialog] .cm-content");
  await editor.click();
  await page.keyboard.press("ControlOrMeta+A");
  await editor.evaluate((el, text) => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, MD);
  await page.getByRole("button", { name: /スライドを作成/ }).click();
  await expect(page.locator("[data-slide-idx]")).toHaveCount(3);
}
const field = (page: Page, name: string) => page.getByRole("textbox", { name, exact: true });
const markdown = async (page: Page) => {
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  return page.locator("textarea.font-mono");
};

test("名前と内容: 消して打ち直しても欄は入れ替わらず、改行は入らない", async ({ page }) => {
  await openDeck(page);
  await page.locator('[data-slide-idx="0"]').click();
  await field(page, "項目 1 名前").click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("鈴木");
  await page.keyboard.press("Enter");
  await expect(field(page, "項目 1 名前")).toHaveValue("鈴木");
  await page.keyboard.press("Tab");
  await expect(field(page, "項目 1 内容")).toBeFocused();
  await page.getByRole("button", { name: "＋ 項目を足す" }).click();
  await field(page, "項目 3 名前").click();
  await page.keyboard.type("山本");
  await page.keyboard.press("Tab");
  await page.keyboard.type("件数を確認");
  await expect(page.locator('[data-slide-idx="0"]')).toContainText("件数を確認");
  await expect(await markdown(page)).toHaveValue(/# 宿題\n\n- 鈴木：日程案を展開\n- 佐藤：項目を棚卸し\n- 山本：件数を確認\n/);
});

test("手順の下の箇条書きと、節ごとに形の違う本文", async ({ page }) => {
  await openDeck(page);
  await page.locator('[data-slide-idx="1"]').click();
  await field(page, "手順 1 内容").click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("名前を入れる");
  await page.getByTitle("手順 2を前へ").click();
  await expect(await markdown(page)).toHaveValue(/1\. 頼む\n {2}- 原稿を渡す\n2\. 登録する\n {2}- ボタンを押す\n {2}- 名前を入れる\n/);
  await page.getByRole("button", { name: "フォーム", exact: true }).click();
  await page.locator('[data-slide-idx="2"]').click();
  await expect(field(page, "本文 見出し 1")).toHaveValue("決定");
  await field(page, "数字 1 値").click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.type("5億円");
  await expect(page.locator('[data-slide-idx="2"]')).toContainText("5億円（前年比 +12%）");
});
