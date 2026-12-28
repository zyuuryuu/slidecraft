/**
 * #989 方針 2 — 表の升目・赤丸と赤枠を、実際のブラウザで直す。マスの範囲選択（Shift＋クリック）と、画像の上の印の
 * ドラッグは、配置とポインタの扱いが要るのでここで見る。操作ごとの Markdown は tests/form-table-marks-code-989.test.tsx。
 */
import { test, expect, type Page } from "@playwright/test";
import { seedDeck } from "./_seed";

const TABLE = "| 形式 | 向いている場面 | 受け取った人は |\n|---|---|---|\n| PowerPoint | 社内で手を入れてもらう | 編集できる |\n| PDF | メールで送る・印刷する | 読むだけ |\n| PNG | チャットや文書に貼る | 見るだけ |\n<!-- mark: rect cell=3,1:4,3 -->";
const IMAGE = "data:image/svg+xml;base64," + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#88aacc"/></svg>').toString("base64");
const DECK = `# 表紙\n\n---\n\n# 書き出しの形式\n\n${TABLE}\n\nTakeaway: PDF と PNG が加わった\n\n---\n\n# 画面\n\n![画面](${IMAGE}){ar=2}\n<!-- mark: rect 10% 10% 20% 20% -->\n\n---\n\n# まとめ\n\n- 終わり`;

const select = (page: Page, title: string) => page.getByText(title, { exact: true }).first().click();
const cell = (page: Page, r: number, c: number) => page.locator(`[data-cell="${r},${c}"]`);
const markdown = async (page: Page) => {
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  return page.locator("textarea.resize-none:not([data-cell])").inputValue();
};

test("表のマスを直し、範囲を選んで赤枠を付け、行を足しても印がずれない", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, DECK);
  await select(page, "書き出しの形式");
  await cell(page, 1, 2).click();
  await page.keyboard.press("End");
  await page.keyboard.type(" OK");
  await expect(cell(page, 1, 2)).toHaveValue("編集できる OK");
  await page.keyboard.press("Enter"); // 下のマスへ
  await expect(cell(page, 2, 2)).toBeFocused();
  await cell(page, 1, 0).click();
  await cell(page, 1, 1).click({ modifiers: ["Shift"] });
  await expect(page.locator("td[data-selected]")).toHaveCount(2);
  await page.getByRole("button", { name: "赤丸" }).click();
  await cell(page, 0, 0).click();
  await page.getByRole("button", { name: "行: ＋下に" }).click();
  await expect(cell(page, 1, 0)).toBeFocused();
  await page.keyboard.type("HTML");
  const md = await markdown(page);
  expect(md).toContain("| HTML |  |  |");
  expect(md).toContain("| PowerPoint | 社内で手を入れてもらう | 編集できる OK |");
  expect(md).toContain("<!-- mark: rect cell=4,1:5,3 -->\n<!-- mark: circle cell=3,1:3,2 -->");
});

test("画像の印をドラッグで動かし、角で大きさを変える", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, DECK);
  await select(page, "画面");
  const pad = page.locator("[data-mark-pad]");
  await pad.scrollIntoViewIfNeeded();
  const box = (await pad.boundingBox())!;
  expect(box.width / box.height).toBeCloseTo(2, 1); // 画像の縦横比のまま
  const drag = async (from: [number, number], to: [number, number]) => {
    const at = ([x, y]: [number, number]): [number, number] => [box.x + (box.width * x) / 100, box.y + (box.height * y) / 100];
    await page.mouse.move(...at(from));
    await page.mouse.down();
    await page.mouse.move(...at([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2]));
    await page.mouse.move(...at(to));
    await page.mouse.up();
  };
  await drag([20, 20], [60, 50]);
  await drag([70, 60], [90, 90]);
  const values = await page.locator('[data-mark="0"] input[type="number"]').evaluateAll((els) => els.map((e) => Number((e as HTMLInputElement).value)));
  [50, 40, 40, 50].forEach((v, i) => expect(Math.abs(values[i] - v)).toBeLessThan(1.5));
});

test("列の揃えと強調をフォームで付けると、プレビューの表に出る（ADR-0050）", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, DECK);
  await select(page, "書き出しの形式");
  await cell(page, 1, 1).click();
  await page.getByRole("group", { name: "揃え" }).getByRole("button", { name: "中央" }).click();
  await page.getByRole("group", { name: "色で強調" }).getByRole("button", { name: "列" }).click();
  await expect(page.locator("[data-highlight]")).toHaveText(/2 列目/);
  const shown = page.locator("td", { hasText: /^メールで送る・印刷する$/ }).last();
  await expect(shown).toHaveCSS("text-align", "center");
  await expect(shown).toHaveCSS("border-left-width", "2px");
  expect(await markdown(page)).toContain("| --- | :-: | --- |");
});

test("数字を見せるボタンと円の評価を押すと、プレビューの表に棒と円が出る（ADR-0052）", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, "# 表紙\n\n---\n\n# 事業\n\n| 事業 | 売上 | 評価 |\n|---|---|---|\n| 法人 | 128 | 済 |\n| 個人 | 64 | 済 |\n\n---\n\n# まとめ\n\n- 終わり");
  await select(page, "事業");
  await cell(page, 1, 1).click();
  await page.getByRole("group", { name: "数字を見せる" }).getByRole("button", { name: "棒" }).click();
  await cell(page, 1, 2).click();
  await page.getByRole("button", { name: "75% 塗った円" }).click();
  await expect(cell(page, 1, 2)).toHaveValue("◕");
  await cell(page, 1, 1).click();
  await page.getByRole("group", { name: "数字を見せる" }).getByRole("button", { name: "濃淡" }).click();
  await page.getByLabel("良し悪し").selectOption("low");
  await expect(page.getByLabel("良し悪し")).toHaveValue("low");
  const shapes = page.locator("[data-table-shapes]").last();
  await expect(shapes.locator("rect")).toHaveCount(2);
  await expect(shapes.locator("[data-rating='3']")).toHaveCount(1);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  expect(await markdown(page)).toContain("| 法人 | 128 | ◕ |\n| 個人 | 64 | 済 |\n<!-- highlight: col=2 bar -->\n<!-- highlight: col=2 scale good=low -->");
});
