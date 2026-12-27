/**
 * ux-budget.spec.ts — the UX budgets that need a real browser (#649, ADR-0039; the principles are in
 * docs/design/ux-principles.md §3/§7, the budgets that need no browser in tests/ux-budget.test.tsx).
 *
 * Ratchet, as in tests/ux-budget.test.tsx: today's violations are frozen below; a new one fails, and so does an
 * entry that is no longer violated (delete it when you fix the place). Never add an entry to get green.
 */
import { test, expect, type Page } from "@playwright/test";
import { seedDeck } from "./_seed";
import { Klm, lowContrast, smallTargets } from "./_ux-probes";

/** The places measured. The ✨ AI panel is not here yet. */
const PLACES: { name: string; root: string; open: (page: Page) => Promise<void> }[] = [
  { name: "編集画面", root: "body", open: async () => {} },
  { name: "ファイル", root: "[role=menu]", open: (page) => page.getByRole("button", { name: /^📁 ファイル/ }).click() },
  { name: "テンプレート", root: "[role=menu]", open: (page) => page.getByTestId("top-bar").getByRole("button", { name: /^テンプレート：/ }).click() },
  { name: "設定", root: "[role=menu]", open: (page) => page.getByRole("button", { name: "設定", exact: true }).click() },
  { name: "原稿入力", root: "[role=dialog]", open: (page) => page.getByRole("button", { name: "📝 原稿入力", exact: true }).click() },
];

/** Targets under 24×24 px without room around them, as "place | label". */
const FROZEN_SMALL: string[] = [
  "ファイル | スライド", "ファイル | ズーム", "ファイル | フェード", "ファイル | プッシュ", "編集画面 | 📑", "編集画面 | ＋",
];

/** Small or not by a pixel or two, depending on the fonts installed (a button is as wide as its letter), so these may
 *  be found or not: seen on CI's Ubuntu or in a development container, not on both. */
const FROZEN_SMALL_BY_FONT: string[] = ["原稿入力 | −", "編集画面 | −", "設定 | ◐", "設定 | ☀", "設定 | JA"];

/** Text under 4.5:1 (3:1 when large), as "place | text", per theme. */
const FROZEN_CONTRAST: Record<"dark" | "light" | "modern", string[]> = {
  dark: [
    "ファイル | .md", "ファイル | .pdf", "ファイル | .pptx", "ファイル | .scft", "ファイル | スライド", "ファイル | 書き出す", "ファイル | 遷移",
    "ファイル | 開く・保存", "原稿入力 | ✓ スライドにする", "原稿入力 | ・ ここに直接貼り付け／入力してもOK", "原稿入力 | （原稿の文字）", "原稿入力 | （行番号）",
    "編集画面 | ✨ AI", "編集画面 | フォーム", "編集画面 | レイアウト", "編集画面 | 詳細を見る", "編集画面 | 📁 ファイル", "編集画面 | （番号）", "設定 | JA",
  ],
  light: [
    "テンプレート | 加工する", "テンプレート | 取り込む", "テンプレート | 技術報告 スタンダード水色", "テンプレート | 新規", "テンプレート | 選ぶ", "テンプレート | （内蔵）",
    "ファイル | .md", "ファイル | .pdf", "ファイル | .pptx", "ファイル | .scft", "ファイル | ズーム", "ファイル | フェード", "ファイル | プッシュ",
    "ファイル | 書き出す", "ファイル | 遷移", "ファイル | 開く・保存", "原稿入力 | Markdown Editor", "原稿入力 | Slide Preview（分割結果）",
    "原稿入力 | ✓ スライドにする", "原稿入力 | ✨ AIで生成", "原稿入力 | ・ ここに直接貼り付け／入力してもOK", "原稿入力 | 📄 Markdown を取込む",
    "原稿入力 | 📝 原稿入力", "原稿入力 | 🧹 原稿を整形", "原稿入力 | （原稿の文字）", "原稿入力 | （行番号）", "編集画面 | Markdown", "編集画面 | スライド",
    "編集画面 | スライドエディタ", "編集画面 | プレビュー — スライド 1", "編集画面 | レイアウト", "編集画面 | 並べ方・見せ方・章・ノート",
    "編集画面 | 自動 → Title.1Title.Single", "編集画面 | 詳細を見る", "編集画面 | 足せる欄", "編集画面 | 💡 提案 1", "編集画面 | （番号）", "設定 | EN",
    "設定 | 言語", "設定 | 配色",
  ],
  modern: [
    "ファイル | スライド", "原稿入力 | ✓ スライドにする", "原稿入力 | ・ ここに直接貼り付け／入力してもOK", "原稿入力 | （原稿の文字）", "原稿入力 | （行番号）",
    "編集画面 | フォーム", "編集画面 | 詳細を見る", "編集画面 | 📁 ファイル", "設定 | JA",
  ],
};

/** Predicted seconds of the three tasks, measured on 2026-12-26. A shorter one: lower the number. */
const KLM_SECONDS = { pasteToPptx: 15.8, changeTemplate: 5.3, askAi: 10.6 };

async function start(page: Page, theme: string): Promise<void> {
  await page.goto("/");
  // A colour or a size caught in the middle of a transition is not what people see.
  await page.addStyleTag({ content: "*, *::before, *::after { transition: none !important; animation: none !important; }" });
  await seedDeck(page);
  await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
}

async function inEveryPlace(page: Page, measure: (root: ReturnType<Page["locator"]>) => Promise<string[]>): Promise<string[]> {
  const found: string[] = [];
  for (const { name, root, open } of PLACES) {
    await open(page);
    await expect(page.locator(root)).toBeVisible();
    found.push(...(await measure(page.locator(root))).map((l) => `${name} | ${l}`));
    if (root !== "body") {
      await page.keyboard.press("Escape");
      await expect(page.locator(root)).toHaveCount(0);
    }
  }
  return [...new Set(found)].sort();
}

test.describe("測り方の確認: わざと違反させた画面で見つかる", () => {
  test("小さい標的: 24px 未満で隣と近いものだけ", async ({ page }) => {
    await page.setContent(`<style>button { position: absolute; padding: 0; border: 0; top: 10px; width: 24px; height: 24px }</style>
      <button style="left: 10px">ok</button>
      <button style="left: 100px; width: 16px; height: 16px">tight</button><button style="left: 118px; width: 16px; height: 16px">tight2</button>
      <button style="left: 200px; width: 16px; height: 16px">alone</button>
      <button style="left: 300px; width: 16px; height: 16px; visibility: hidden">hidden</button>`);
    expect((await smallTargets(page.locator("body"))).map((t) => t.label)).toEqual(["tight", "tight2"]);
  });

  test("薄い文字: 親の背景・半透明・大きい字・押せないボタンを見分ける", async ({ page }) => {
    await page.setContent(`<body style="background: #fff; color: #000">
      <p style="color: #777">4.48</p><p style="color: #767676">4.54</p>
      <p style="color: #949494; font-size: 24px">large</p>
      <div style="background: #000"><p style="color: #333">on black</p></div>
      <p style="color: rgb(0 0 0 / 0.4)">half colour</p><div style="opacity: 0.4"><p>half parent</p></div>
      <button disabled style="color: #eee">disabled</button><p style="color: #eee">🎨</p></body>`);
    const found = await lowContrast(page.locator("body"));
    expect(found.map((t) => t.label)).toEqual(["4.48", "on black", "half colour", "half parent"]);
    expect(found[0].ratio).toBeCloseTo(4.48, 1);
  });
});

test("WCAG 2.2 2.5.8: 押すところは 24×24 px 以上（今ある違反は凍結）", async ({ page }) => {
  await start(page, "dark");
  const found = await inEveryPlace(page, async (root) => (await smallTargets(root)).map((t) => t.label));
  expect(found.filter((l) => !FROZEN_SMALL_BY_FONT.includes(l))).toEqual([...FROZEN_SMALL].sort());
});

for (const theme of ["dark", "light", "modern"] as const) {
  test(`WCAG 2.2 1.4.3: 文字のコントラストは 4.5:1 以上・${theme}（今ある違反は凍結）`, async ({ page }) => {
    await start(page, theme);
    expect(await inEveryPlace(page, async (root) => (await lowContrast(root)).map((t) => t.label))).toEqual([...FROZEN_CONTRAST[theme]].sort());
  });
}

/** A local AI (Ollama's API) that answers at once: the time of the AI itself is not the task's. */
async function localAi(page: Page, answer: string): Promise<void> {
  const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };
  const chunk = { id: "1", object: "chat.completion.chunk", created: 0, model: "llama3.1", choices: [{ index: 0, delta: { content: answer }, finish_reason: null }] };
  await page.route("http://localhost:11434/v1/**", (route) =>
    route.request().url().endsWith("/models")
      ? route.fulfill({ headers, json: { object: "list", data: [{ id: "llama3.1", object: "model" }] } })
      : route.fulfill({ headers, contentType: "text/event-stream", body: `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n` }),
  );
}

// The three tasks are those of docs/design/ux-principles.md §5.4.
test.describe("KLM: 代表タスク 3 本の予測時間が固定値を超えない", () => {
  test("原稿を貼って PPTX を出す", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto("/");
    await page.evaluate(() => navigator.clipboard.writeText("# 貼った表紙\n\n---\n\n# 貼った本文\n\n- 一つ目"));
    const klm = new Klm(page);
    await klm.press(page.getByRole("button", { name: "📝 原稿入力", exact: true }));
    await klm.press(page.locator(".cm-editor .cm-content"));
    await klm.keys("Control+v");
    await klm.press(page.getByRole("button", { name: /スライドにする/ }));
    await expect(page.locator("[data-slide-idx]")).toHaveCount(2);
    const download = page.waitForEvent("download");
    await klm.press(page.getByRole("button", { name: /^📁 ファイル/ }));
    await klm.press(page.getByRole("menuitem", { name: /PPTX/ }));
    expect((await download).suggestedFilename()).toMatch(/\.pptx$/);
    expect(klm.seconds, klm.operators).toBe(KLM_SECONDS.pasteToPptx);
  });

  test("テンプレートを変える", async ({ page }) => {
    await page.goto("/");
    await seedDeck(page);
    const klm = new Klm(page);
    await klm.press(page.getByTestId("top-bar").getByRole("button", { name: /^テンプレート：/ }));
    await klm.press(page.getByRole("menuitem", { name: /エグゼクティブ/ }));
    await expect(page.getByTestId("top-bar").getByRole("button", { name: /^テンプレート：エグゼクティブ/ })).toBeVisible();
    expect(klm.seconds, klm.operators).toBe(KLM_SECONDS.changeTemplate);
  });

  test("AI に 1 枚直させる（指摘から頼んで、案を採り入れるまで）", async ({ page }) => {
    await localAi(page, "# 詳細な考察\n\n- 利用率が目標未達\n- 応答が業界平均の三倍");
    await page.goto("/");
    await seedDeck(page);
    const klm = new Klm(page);
    await klm.press(page.getByRole("button", { name: /詳細を見る/ }));
    await klm.press(page.getByRole("button", { name: "✨直す" }).first());
    await klm.press(page.getByRole("button", { name: "生成", exact: true }));
    await klm.press(page.getByRole("button", { name: /^採用/ }));
    await expect(page.getByRole("textbox", { name: "本文", exact: true })).toHaveValue(/利用率が目標未達/);
    expect(klm.seconds, klm.operators).toBe(KLM_SECONDS.askAi);
  });
});
