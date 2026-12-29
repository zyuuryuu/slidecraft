/**
 * #990: 実際のキー操作で、フォームの項目ごとの欄を直す。改行・字下げ・消去のあともカーソルが飛ばず、
 * プレビューに反映されること（jsdom では確かめられない部分）。
 */
import { test, expect, type Page } from "@playwright/test";

const MD = `# 手順

<!-- step -->
### 選ぶ
- 内蔵から選ぶ

<!-- step -->
### 頼む
- 原稿を渡す

<!-- step -->
### 配る
- 書き出す

---

# 数字で見る

<!-- kpi -->
### 売上
120 億円
前年比 +12%

<!-- kpi -->
### 利益
40 億円
過去最高

<!-- kpi -->
### 件数
3 件
新規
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
  await expect(page.locator("[data-slide-idx]")).toHaveCount(2);
}

test("手順の内容を打つ: 改行で項目が増え、Tab で字下げ、Backspace で前の行につながる", async ({ page }) => {
  await openDeck(page);
  await page.locator('[data-slide-idx="0"]').click();
  const body = page.getByRole("textbox", { name: "手順 1 内容" });
  await expect(body).toHaveValue("• 内蔵から選ぶ");
  await body.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("6 本ある");
  await expect(body).toHaveValue("• 内蔵から選ぶ\n• 6 本ある");
  await page.keyboard.press("Tab");
  await expect(body).toHaveValue("• 内蔵から選ぶ\n  • 6 本ある");
  await page.keyboard.type("よ");
  await expect(body).toHaveValue("• 内蔵から選ぶ\n  • 6 本あるよ");
  // 途中の行で打っても、カーソルは末尾へ飛ばない
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("まず");
  await expect(body).toHaveValue("• まず内蔵から選ぶ\n  • 6 本あるよ");
  // 行頭の Backspace は前の行につなげる
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Backspace");
  await expect(body).toHaveValue("• まず内蔵から選ぶ\n  • 6 本あるよ");
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  await expect(page.locator("textarea.font-mono")).toHaveValue(/### 選ぶ\n- まず内蔵から選ぶ\n {2}- 6 本あるよ\n/);
});

test("KPI の値を打ち直すと、プレビューの数字が変わる", async ({ page }) => {
  await openDeck(page);
  await page.locator('[data-slide-idx="1"]').click();
  const value = page.getByRole("textbox", { name: "数字 1 値" });
  await value.click();
  await page.keyboard.press("ControlOrMeta+A");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("150 億円");
  await expect(value).toHaveValue("150 億円");
  await expect(page.getByRole("textbox", { name: "数字 1 補足" })).toHaveValue("前年比 +12%");
  await expect(page.locator('[data-slide-idx="1"]')).toContainText("150 億円");
});

test("空の内容に日本語入力で打っても、変換が途切れない", async ({ page }) => {
  await openDeck(page);
  await page.locator('[data-slide-idx="0"]').click();
  await page.getByRole("button", { name: "＋ 手順を追加" }).click();
  const body = page.getByRole("textbox", { name: "手順 4 内容" });
  await body.click();
  const cdp = await page.context().newCDPSession(page);
  for (const text of ["み", "みな", "みなお", "見直"]) {
    await cdp.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    await expect(body).toHaveValue(text); // 変換中は書き換えない
  }
  await cdp.send("Input.insertText", { text: "見直す" });
  await expect(body).toHaveValue("• 見直す");
  await page.keyboard.type("ね");
  await expect(body).toHaveValue("• 見直すね");
});

test("移動と削除のボタンは編集中の項目だけに出て、キーボードだけで使える", async ({ page }) => {
  await openDeck(page);
  const heading = (n: number) => page.getByRole("textbox", { name: `手順 ${n} 見出し`, exact: true });
  const shown = (title: string) => page.getByTitle(title).evaluate((el) => getComputedStyle(el.parentElement!).opacity);
  await page.locator("[data-slide-idx]").first().hover();
  await heading(2).focus();
  expect(await shown("手順 2を前へ")).toBe("1");
  expect(await shown("手順 1を後ろへ")).toBe("0");
  expect(await shown("手順 3を前へ")).toBe("0");
  const [a, b, c] = [await heading(1).inputValue(), await heading(2).inputValue(), await heading(3).inputValue()];
  await page.keyboard.press("Shift+Tab"); // 削除
  await page.keyboard.press("Shift+Tab"); // 後ろへ
  await expect(page.getByTitle("手順 2を後ろへ")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByTitle("手順 3を前へ")).toBeFocused(); // 端では「後ろへ」が使えないので「前へ」
  expect([await heading(1).inputValue(), await heading(2).inputValue(), await heading(3).inputValue()]).toEqual([a, c, b]);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(page.getByTitle("手順 1を後ろへ")).toBeFocused();
  expect([await heading(1).inputValue(), await heading(2).inputValue(), await heading(3).inputValue()]).toEqual([b, a, c]);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter"); // 手順 1 を削除
  await expect(heading(1)).toBeFocused();
  await expect(heading(1)).toHaveValue(a);
  await expect(heading(3)).toHaveCount(0);
});
