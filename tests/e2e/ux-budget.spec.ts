/**
 * ux-budget.spec.ts — the UX budgets that need a real browser (#649, ADR-0039; the principles are in
 * docs/design/ux-principles.md §3/§7, the budgets that need no browser in tests/ux-budget.test.tsx).
 *
 * There are no known violations left (#649 follow-up, 2026-12-28), so nothing is frozen: a new one fails. Fix the place; do
 * not add an exception list to get green. The colours themselves are checked in tests/theme-contrast.test.ts.
 */
import { test, expect, type Page } from "@playwright/test";
import { seedDeck } from "./_seed";
import { Klm, lowContrast, smallTargets } from "./_ux-probes";

const button = (page: Page, name: RegExp | string) => page.getByRole("button", { name, exact: typeof name === "string" }).first();
/** The places measured. Those with `leave` are part of the page (no dialog or menu that Esc closes). */
const PLACES: { name: string; root: string; open: (page: Page) => Promise<void>; leave?: (page: Page) => Promise<void> }[] = [
  { name: "編集画面", root: "body", open: async () => {}, leave: async () => {} },
  { name: "課題の一覧", root: "body", open: (page) => button(page, /詳細を見る/).click(), leave: (page) => page.mouse.click(640, 700) },
  { name: "フォームの折りたたみ", root: "body", open: async (page) => { await button(page, /^レイアウト/).click(); await button(page, /^スライドの設定/).click(); }, leave: async (page) => { await button(page, /^レイアウト/).click(); await button(page, /^スライドの設定/).click(); } },
  { name: "目次", root: "[role=menu]", open: (page) => page.locator("button[title=目次のスライドを作る]").click() },
  { name: "ファイル", root: "[role=menu]", open: (page) => button(page, /^📁 ファイル/).click() },
  { name: "テンプレート", root: "[role=dialog]", open: (page) => button(page, /^テンプレート：/).click() },
  { name: "設定", root: "[role=menu]", open: (page) => button(page, "設定").click() },
  { name: "原稿入力", root: "[role=dialog]", open: (page) => button(page, "📝 原稿入力").click() },
  { name: "AI アプリなしで使う", root: "[data-testid=ai-hub]", open: (page) => button(page, /✨ AI/).click(), leave: (page) => button(page, /✨ AI/).click() },
];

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
  for (const { name, root, open, leave } of PLACES) {
    await open(page);
    await expect(page.locator(root)).toBeVisible();
    found.push(...(await measure(page.locator(root))).map((l) => `${name} | ${l}`));
    if (leave) {
      await leave(page);
    } else {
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

test("始める画面: 押すところの大きさと、3 つの配色のコントラスト", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("start-screen")).toBeVisible();
  expect(await smallTargets(page.locator("body"))).toEqual([]);
  for (const theme of ["dark", "light", "modern"]) {
    await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
    await expect.poll(() => lowContrast(page.locator("body")), { message: theme }).toEqual([]); // the buttons fade to the new colours
  }
});

test("WCAG 2.2 2.5.8: 押すところは 24×24 px 以上", async ({ page }) => {
  await start(page, "dark");
  expect(await inEveryPlace(page, async (root) => (await smallTargets(root)).map((t) => `${t.label} ${t.size}`))).toEqual([]);
});

for (const theme of ["dark", "light", "modern"] as const) {
  test(`WCAG 2.2 1.4.3: 文字のコントラストは 4.5:1 以上・${theme}`, async ({ page }) => {
    await start(page, theme);
    expect(await inEveryPlace(page, async (root) => (await lowContrast(root)).map((t) => `${t.label} ${t.ratio}`))).toEqual([]);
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
    await klm.press(page.getByRole("button", { name: /^テンプレート：/ }));
    await klm.press(page.getByRole("dialog", { name: "テンプレート" }).getByRole("button", { name: /エグゼクティブ/ }));
    await expect(page.getByRole("button", { name: /^テンプレート：エグゼクティブ/ })).toBeVisible();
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
