/**
 * connect-drawer-978.spec.ts — #978（#689・#952 の後継）: AI アプリとつなぐ窓を実ブラウザで。
 * ブラウザ版は協働が使えないので、アプリ内 AI を開いた状態で始まる。「AI アプリを使う」でつなぐ窓に入れ替わる（2 つを同時に
 * 出さない）。ここで固定するのは、寸法（スクロールなし・幅・全高）、ぼかしとその外し方、Esc・背景クリック・フォーカス、
 * キーボードだけの操作。つながった後（自動で閉じる・右の列）は単体テスト（tests/connect-drawer-978.test.tsx・
 * tests/ai-hub-live-d2.test.tsx）で固定している（ブラウザ版では協働ホストを起動できない）。
 */
import { test, expect, type Page } from "@playwright/test";
import { seedDeck } from "./_seed";

const aiButton = (page: Page) => page.getByRole("button", { name: /✨ AI/ });
const drawer = (page: Page) => page.getByTestId("connect-drawer");
const overlay = (page: Page) => page.locator("[data-slot=sheet-overlay]");
const settled = (page: Page) => expect.poll(async () => { const b = (await drawer(page).boundingBox())!; return Math.round(b.x + b.width); }).toBe(page.viewportSize()!.width);

async function openDrawer(page: Page) {
  await page.goto("/");
  await seedDeck(page);
  await page.evaluate(() => localStorage.setItem("slidecraft_ai_noapp_open", "0")); // 「AI アプリを使う」を選んだことがある
  await aiButton(page).click();
  await expect(drawer(page)).toBeVisible();
  await settled(page);
}

test("1280×800: full height, 440–560 px, nothing to scroll; 4 apps and one filled button", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openDrawer(page);
  const box = (await drawer(page).boundingBox())!;
  expect(box.y).toBe(0);
  expect(box.height).toBe(800);
  expect(box.width).toBeGreaterThanOrEqual(440);
  expect(box.width).toBeLessThanOrEqual(560);
  const scrolls = await drawer(page).evaluate((d) => [d, ...d.querySelectorAll("*")].filter((e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)).length);
  expect(scrolls).toBe(0);
  await expect(drawer(page).locator("[data-testid=connect-targets] [aria-pressed]")).toHaveCount(4);
  await expect(drawer(page).locator("button.bg-accent")).toHaveCount(1);
  await expect(page.getByText(/編集対象:/)).toHaveCount(0); // the in-app AI is not open at the same time
});

test("a narrow window: the drawer takes the full width", async ({ page }) => {
  await openDrawer(page);
  await page.setViewportSize({ width: 600, height: 800 });
  await expect.poll(async () => (await drawer(page).boundingBox())!.width).toBe(600);
});

test("Esc, the backdrop and 戻る close it, and focus returns to ✨ AI", async ({ page }) => {
  await openDrawer(page);
  const close: Array<() => Promise<void>> = [
    () => page.keyboard.press("Escape"),
    () => page.mouse.click(100, 400),
    () => drawer(page).getByRole("button", { name: "戻る" }).click(),
  ];
  for (const [i, how] of close.entries()) {
    if (i > 0) { await aiButton(page).click(); await settled(page); }
    await how();
    await expect(drawer(page)).toHaveCount(0);
    await expect(aiButton(page)).toBeFocused();
  }
});

test("keyboard only: choose an app, copy; help appears after the first try and stays after a reload", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openDrawer(page);
  await expect(drawer(page).getByRole("button", { name: "Claude Code" })).toBeFocused();
  await expect(page.getByTestId("connect-help")).toHaveCount(0);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter"); // GitHub Copilot
  await expect(drawer(page).getByRole("button", { name: "GitHub Copilot", exact: true })).toHaveAttribute("aria-pressed", "true");
  for (let i = 0; i < 5; i++) await page.keyboard.press("Tab"); // VS Code, Cursor, AI アプリなし, 戻る, main
  await expect(page.getByTestId("connect-main")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(drawer(page).getByRole("status")).toContainText("コピーしました");
  await page.reload();
  await aiButton(page).click();
  await page.getByTestId("connect-help").click();
  await expect(page.getByRole("button", { name: "接続を確認" })).toBeVisible();
});

test("the backdrop is blurred with a real GPU, and plain but darker without one or when the OS asks for less transparency", async ({ page }) => {
  const backdrop = async () => overlay(page).evaluate((e) => { const c = getComputedStyle(e); return { blur: c.backdropFilter, alpha: Number(/[\d.]+(?=\)$)/.exec(c.backgroundColor)?.[0] ?? 1) }; });
  // The page reads the GPU's name once per load → fake a real one (headless Chrome draws in software).
  await page.addInitScript(() => {
    const get = WebGLRenderingContext.prototype.getParameter;
    WebGLRenderingContext.prototype.getParameter = function (p: number) { return p === 0x9246 ? ((window as { __gpu?: string }).__gpu ?? "ANGLE (Apple, Apple M2)") : get.call(this, p); };
    const mm = window.matchMedia.bind(window);
    window.matchMedia = (q: string) => (q.includes("prefers-reduced-transparency") && localStorage.getItem("e2e_reduce") ? ({ matches: true } as MediaQueryList) : mm(q));
  });
  await openDrawer(page);
  const normal = await backdrop();
  await page.evaluate(() => localStorage.setItem("e2e_reduce", "1"));
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toHaveCount(0);
  await aiButton(page).click();
  await settled(page);
  const reduced = await backdrop();
  expect(reduced.blur).toBe("none");
  expect(reduced.alpha).toBeGreaterThan(normal.alpha);
  expect(normal.blur).toContain("blur(");
});
