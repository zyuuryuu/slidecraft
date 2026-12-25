/**
 * collab-panel-689.spec.ts — #689 → #952: ✨ AI パネルの「AI アプリとつなぐ」画面を実ブラウザで。
 * ブラウザ版は協働が使えないので、アプリ内 AI を開いた状態で始まる。「AI アプリなしで使う」を畳むと接続の画面に入れ替わり
 * （2 つを同時に出さない）、見えるのは「接続先 4 つ → つなぐ」だけ。つなぐを押すと接続を確認・詳細が出て、読み直しても残る。
 * 接続後の「…」（停止・接続の設定）は単体テスト（tests/collab-panel-two-layer-689.test.tsx）で固定している
 * （ブラウザ版では協働ホストを起動できない）。
 */
import { test, expect, type Page } from "@playwright/test";
import { seedDeck } from "./_seed";

const openPanel = (page: Page) => page.getByRole("button", { name: /✨ AI/ }).click();

test("#952: one section at a time; the connect step is one move, and help appears only after つなぐ", async ({ page }) => {
  await page.goto("/");
  await seedDeck(page);
  await openPanel(page);
  const picker = page.getByTestId("connect-targets");
  await expect(page.getByText(/編集対象:/)).toBeVisible();
  await expect(picker).toHaveCount(0);

  await page.getByTestId("ai-noapp-toggle").click();
  await expect(picker).toBeVisible();
  await expect(page.getByText(/編集対象:/)).toHaveCount(0);
  await expect(page.getByTestId("ai-hub").locator("button:visible")).toHaveCount(7); // 4 apps, つなぐ, AI アプリなし, ×
  expect((await picker.boundingBox())!.width).toBeLessThanOrEqual(520); // no window-wide bars

  // Keyboard only: choose an app, then つなぐ.
  await picker.getByRole("button", { name: "Claude" }).first().focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter"); // GitHub Copilot
  for (let i = 0; i < 3; i++) await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "GitHub Copilot とつなぐ" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "接続を確認" })).toBeVisible();

  await page.reload();
  await openPanel(page); // the folded in-app AI is remembered
  await expect(page.getByRole("button", { name: "接続を確認" })).toBeVisible();
  await expect(page.getByTestId("collab-details-toggle")).toBeVisible();
});
