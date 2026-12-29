/**
 * 本文の 1 つの欄に、手で自然に書く。実際のキー操作で、打った文字とカーソルが勝手に変わらず、プレビューと Markdown には
 * 箇条書き・番号・字下げとして入ること（jsdom では確かめられない部分）。
 */
import { test, expect, type Page } from "@playwright/test";

const MD = "# 宿題\n\n- 田中：日程案を展開\n- 佐藤：項目を棚卸し\n\n---\n\n# 進め方\n\n1. 登録する\n  - ボタンを押す\n2. 頼む\n";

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
  await expect(page.locator("[data-slide-idx]")).toHaveCount(2);
  await page.locator('[data-slide-idx="0"]').click();
}
const body = (page: Page) => page.getByRole("textbox", { name: "本文", exact: true });
const markdown = async (page: Page) => {
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  return page.locator("textarea.font-mono");
};

test("全部消して打ち直す: 記号も改行も打ったまま、途中への書き足しでもカーソルが飛ばない", async ({ page }) => {
  await openDeck(page);
  await expect(body(page)).toHaveValue("- 田中：日程案を展開\n- 佐藤：項目を棚卸し");
  await body(page).click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("・売上\n・利益\n・費用");
  await page.keyboard.press("Tab");
  await expect(body(page)).toBeFocused();
  await expect(body(page)).toHaveValue("・売上\n・利益\n  ・費用");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("営業");
  await expect(body(page)).toHaveValue("・売上\n・営業利益\n  ・費用");
  await expect(page.locator('[data-slide-idx="0"]')).toContainText("営業利益");
  await expect(page.locator('[data-slide-idx="0"]')).not.toContainText("・");
  await expect(await markdown(page)).toHaveValue(/# 宿題\n\n- 売上\n- 営業利益\n {2}- 費用\n?$/);
});

test("日本語の変換中も、文字とカーソルはそのまま", async ({ page }) => {
  await openDeck(page);
  await body(page).fill("・");
  const ime = await page.context().newCDPSession(page);
  for (const text of ["う", "うり", "うりあげ", "売上"]) {
    await ime.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    await expect(body(page)).toHaveValue(`・${text}`);
  }
  await ime.send("Input.insertText", { text: "売上" });
  await page.keyboard.press("Enter");
  await page.keyboard.type("①と②");
  await expect(body(page)).toHaveValue("・売上\n①と②");
  await expect(await markdown(page)).toHaveValue(/# 宿題\n\n- 売上\n①と②\n?$/);
});

test("Excel のマスを貼ると表になる", async ({ page }) => {
  await openDeck(page);
  await body(page).click();
  await body(page).evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/plain", "月\t売上\r\n4月\t120\r\n");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('[data-slide-idx="0"] table')).toContainText("120");
  await expect(body(page)).toHaveValue("- 田中：日程案を展開\n- 佐藤：項目を棚卸し");
});
