/**
 * #989 方針 1 — フォームに欄の無いもの（表・赤丸・layout ブロック・2 枚目の画像など）が案内として見え、「Markdown で編集」で
 * その部分が画面に見える位置で開く。折り返しと文字の大きさで決まる送り量は jsdom では確かめられないので、ここで見る。
 * 文言・対応表・カーソル位置は tests/form-notation-coverage-989.test.tsx。
 */
import { test, expect, type Page } from "@playwright/test";
import { seedDeck } from "./_seed";

// A code block is not split into several slides the way a long bullet list is, so the slide stays longer than the box.
const LONG = "```log\n" + Array.from({ length: 60 }, (_, k) => `${k + 1} ${"折り返しが起きるくらい長い記録の行。".repeat(6)}`).join("\n") + "\n```";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const TABLE = "| 項目 | 値 |\n|---|---|\n| 売上 | 120 |\n| 原価 | 80 |\n<!-- mark: circle cell=2,2 \"未達\" -->";
const LAYOUT = '```layout\n<div style="display:flex; gap:12px"><div><h3>速い</h3><p>一瞬</p></div><div><h3>安い</h3><p>無料</p></div></div>\n```';
const CARDS = '```layout\n<div style="display:grid; grid-template-columns:repeat(2, 1fr); gap:24px">\n' + [["accent1", "rocket", "速い"], ["accent2", "shield", "崩れない"]].map(([c, i, h]) =>
  `<div style="background:color-mix(in srgb, var(--${c}) 12%, white); border-radius:12px; padding:24px">\n<icon name="${i}" style="color:var(--accent1); width:56px"/>\n<h3>${h}</h3>\n<p>内容</p>\n</div>`).join("\n") + "\n</div>\n```";
const DECK = `# 表紙\n\n---\n\n# 実績\n\n${TABLE}\n\nTakeaway: 売上が伸びた\n\n---\n\n# 特長\n\n${LAYOUT}\n\n---\n\n# 長い記録\n\n${LONG}\n\n![左](${PNG})\n\n![右](${PNG})\n\n---\n\n# まとめ\n\n- 終わり`;

const select = (page: Page, title: string) => page.getByText(title, { exact: true }).first().click();
const guide = (page: Page, id: string) => page.locator(`[data-notation="${id}"][data-form="guide"]`);
const markdown = (page: Page) => page.locator("textarea.resize-none");

test("表・赤丸・layout ブロックがフォームに見え、ボタンでその部分の Markdown が開く", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, DECK);
  await select(page, "実績");
  await expect(page.locator('[data-notation="table"]')).toBeVisible();
  await expect(page.locator('[data-notation="marks"]')).toBeVisible();
  await select(page, "特長");
  await expect(page.locator('[data-notation="layoutBlock"]')).toBeVisible();
});

test("#993 カードの文字をフォームで打つと、プレビューと Markdown のその文字だけが変わる", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, DECK);
  await select(page, "特長");
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  const before = await markdown(page).inputValue();
  await page.getByRole("button", { name: "フォーム", exact: true }).click();
  const heading = page.locator('[data-notation="layoutBlock"] textarea').nth(2);
  await expect(heading).toHaveValue("安い");
  await heading.fill("");
  await heading.pressSequentially("R&D fee");
  await expect(heading).toBeFocused();
  await expect(page.getByText("R&D fee").filter({ visible: true }).first()).toBeVisible(); // the slide drawn beside the form
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  await expect(markdown(page)).toHaveValue(before.replace("安い", "R&amp;D fee"));
});

test("#1002 カードのアイコンと色をフォームで選ぶと、Markdown のその値だけが変わる", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, `# 表紙\n\n---\n\n# 強み\n\n${CARDS}\n\n---\n\n# まとめ\n\n- 終わり`);
  await select(page, "強み");
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  const before = await markdown(page).inputValue();
  await page.getByRole("button", { name: "フォーム", exact: true }).click();
  const block = page.locator('[data-notation="layoutBlock"]');
  await block.getByRole("button", { name: /^アイコン：/ }).nth(1).click();
  await page.getByRole("button", { name: "稲妻", exact: true }).click();
  await expect(block.getByRole("button", { name: /^アイコン：稲妻/ })).toBeVisible();
  await block.getByRole("button", { name: /^背景の色：/ }).nth(1).click();
  await page.getByRole("button", { name: "アクセント 4", exact: true }).click();
  await expect(block.getByRole("button", { name: /^背景の色：アクセント 4/ })).toBeVisible();
  await page.getByRole("button", { name: "Markdown", exact: true }).click();
  await expect(markdown(page)).toHaveValue(before.replace("--accent2) 12%", "--accent4) 12%").replace('name="shield"', 'name="zap"'));
  // #1002 の 3: 足したカードは隣に並び、列の数もそろう
  await page.getByRole("button", { name: "フォーム", exact: true }).click();
  await block.getByRole("button", { name: "＋ カードを足す" }).click();
  await expect(block.locator('textarea[aria-label="見出し"]')).toHaveCount(3);
  await expect(block.getByLabel("1 行に並べる数")).toHaveValue("3");
  await block.getByTitle("カード 3を前へ").click();
  await expect(block.locator('textarea[aria-label="見出し"]').nth(1)).toHaveValue("見出し");
});

test("折り返しの多い長い Markdown でも、開いた位置が画面の中に入る", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page, DECK);
  await select(page, "長い記録");
  // The 2nd image is a notation that still has a guide line (the notes got their own field in #992).
  await guide(page, "image").getByRole("button").click();
  const area = markdown(page);
  await expect(area).toBeFocused();
  const seen = await area.evaluate((el: HTMLTextAreaElement) => {
    // Lay the text before the caret out in a mirror to find the caret line's own y.
    const m = document.createElement("div");
    const cs = getComputedStyle(el);
    Object.assign(m.style, { position: "absolute", visibility: "hidden", whiteSpace: "pre-wrap", overflowWrap: "break-word", width: `${el.clientWidth}px`, boxSizing: "border-box", padding: cs.padding, font: cs.font, lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing });
    m.textContent = el.value.slice(0, el.selectionStart) + "|";
    document.body.appendChild(m);
    const y = m.scrollHeight;
    m.remove();
    return { y: y - el.scrollTop, h: el.clientHeight, scrolled: el.scrollTop, next: el.value.slice(el.selectionStart, el.selectionStart + 5) };
  });
  expect(seen.next).toBe("![右](");
  expect(seen.scrolled).toBeGreaterThan(0); // self-check: the text is longer than the box
  expect(seen.y).toBeGreaterThan(0);
  expect(seen.y).toBeLessThanOrEqual(seen.h + 20);
});
