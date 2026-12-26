/**
 * 自動フォーム（試作）— 自由な形の Markdown から作ったフォームを、実際の画面で打って確かめる。
 * 見分け方・1 か所だけ書き換わること・消えないことは tests/md-form.test.ts（同梱サンプル全スライド）。
 * ここは単体テストで見られないもの: フォーカス中に欄が消えない・改行と「• 」・プレビューと Markdown への反映。
 */
import { test, expect, type Page } from "@playwright/test";
import { seedDeck } from "./_seed";

const DECK = `# 定例会議のまとめ

### 決定事項
- 定例は毎週水曜 10 時
- 資料は共有フォルダに集約

### 宿題
- 田中：日程案を展開
- 佐藤：データ項目を棚卸し

### 次回
来週水曜に進み具合を持ち寄る。

---

# 作業の分担

### 要件定義
- 担当：田中
- 期限：7月末

### 設計
- 担当：佐藤
- 期限：8月中旬

### 移行
- 担当：山本

---

# 今期の数字

- 売上：4.2億円（前年比 +12%）
- 粗利率：31.5%
- 継続率：98%

---

# 始め方

1. 登録する
   - ボタンを押す
   - 最初の 1 回だけ
2. 話しかける
   - 作りたい資料を頼む
3. 許可する
   - 確認が出たら押す`;

const field = (page: Page, id: string) => page.locator(`[data-md-field="${id}"]`);
const markdown = async (page: Page) => {
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  const md = await page.locator("textarea.resize-none").inputValue();
  await page.getByRole("button", { name: /自動フォーム/ }).click();
  return md;
};
async function open(page: Page, title: string) {
  await page.getByText(title, { exact: true }).first().click();
  await page.getByRole("button", { name: /自動フォーム/ }).click();
  await expect(field(page, "title")).toHaveValue(title);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, DECK);
});

test("行名が欄の名前になり、無い欄に書くと行が増える", async ({ page }) => {
  await open(page, "作業の分担");
  await expect(page.locator('[data-shape="records"]')).toBeVisible();
  const before = await markdown(page);
  await expect(page.getByLabel("担当", { exact: true })).toHaveCount(3);
  await page.getByLabel("期限", { exact: true }).nth(2).fill("9月末");
  await field(page, "title").focus();
  expect(await markdown(page)).toBe(before.replace("- 担当：山本", "- 担当：山本\n- 期限：9月末"));
});

test("値を消して打ち直す間も欄は消えず、その値だけが変わる", async ({ page }) => {
  await open(page, "今期の数字");
  const before = await markdown(page);
  const value = page.getByLabel("値", { exact: true }).first();
  await value.click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await expect(page.getByRole("alert")).toBeVisible(); // empty is not written
  await page.keyboard.type("5.0億円", { delay: 30 });
  await expect(value).toHaveValue("5.0億円");
  await expect(value).toBeFocused();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await field(page, "title").focus();
  expect(await markdown(page)).toBe(before.replace("4.2億円", "5.0億円"));
});

test("箇条書きの欄: Enter で「• 」つきの行が増える。区切りになる入力は書き込まない", async ({ page }) => {
  await open(page, "定例会議のまとめ");
  const before = await markdown(page);
  const list = page.getByLabel("箇条書き", { exact: true });
  await list.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("窓口は田中", { delay: 20 });
  await expect(list).toHaveValue("• 定例は毎週水曜 10 時\n• 資料は共有フォルダに集約\n• 窓口は田中");
  const text = page.getByLabel("文章", { exact: true });
  await text.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type("\n---");
  await expect(page.getByRole("alert")).toContainText("区切り");
  await field(page, "title").focus();
  const after = await markdown(page);
  expect(after.replace(/。\n--(?=\n|$)/, "。")).toBe(before.replace("- 資料は共有フォルダに集約", "- 資料は共有フォルダに集約\n- 窓口は田中"));
});

test("手順: 足す・並べ替える・消すと番号が付き直り、元に戻せる", async ({ page }) => {
  await open(page, "始め方");
  const before = await markdown(page);
  const steps = page.locator('[data-shape="steps"]');
  await steps.getByRole("button", { name: "下へ" }).first().click();
  expect(await markdown(page)).toMatch(/1\. 話しかける[\s\S]*2\. 登録する[\s\S]*3\. 許可する/);
  await steps.getByRole("button", { name: "＋ 手順を足す" }).click();
  await expect(page.getByLabel("見出し", { exact: true })).toHaveCount(4);
  await steps.getByRole("button", { name: "削除" }).last().click();
  await steps.getByRole("button", { name: "下へ" }).first().click();
  expect(await markdown(page)).toBe(before);
});
