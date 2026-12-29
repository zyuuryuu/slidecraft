/**
 * template-adjust.spec.ts — #570 段 2「テンプレ調整」を実ブラウザで: マスターメニューの「テンプレ調整」から
 * 操作帯を開き、タイトルのスライダを動かすとメインプレビューのタイトル文字が即座に大きくなること、
 * 適用で「（調整）」マスターが選ばれること、キャンセルで元の大きさに戻ること。
 */
import { test, expect, type Page } from "@playwright/test";
import { seedDeck } from "./_seed";

const TITLE = "移行計画レビュー";
/** Largest rendered px size of the cover title (the main preview; thumbnails render it smaller). */
const titlePx = async (page: Page) =>
  Math.max(...(await page.getByText(TITLE, { exact: true }).evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)))));

async function openAdjust(page: Page) {
  await page.getByRole("button", { name: /^テンプレート：/ }).click(); // the name above the preview → the template dialog
  await page.getByRole("dialog", { name: "テンプレート" }).getByRole("button", { name: /テンプレート調整/ }).click();
  const panel = page.getByRole("region", { name: "テンプレート調整" });
  await expect(panel).toBeVisible();
  return panel;
}

test.describe("Template adjust (#570)", () => {
  test("title slider reflects live in the preview; apply registers an adjusted master", async ({ page }) => {
    await page.goto("/");
    await seedDeck(page);
    const before = await titlePx(page);
    const panel = await openAdjust(page);
    await expect(page.getByRole("button", { name: /^テンプレート：/ })).toBeDisabled(); // one template change at a time
    await expect(panel.getByRole("button", { name: "調整を適用" })).toBeDisabled(); // nothing changed yet

    await panel.getByRole("slider", { name: "タイトル" }).fill("150");
    await expect(panel.getByText("150%")).toBeVisible();
    await expect.poll(() => titlePx(page), { timeout: 10_000 }).toBeGreaterThan(before * 1.2);

    await panel.getByRole("button", { name: "調整を適用" }).click();
    await expect(panel).toBeHidden();
    await expect(page.getByRole("button", { name: /^テンプレート：/ })).toContainText("（調整）");
    expect(await titlePx(page)).toBeGreaterThan(before * 1.2);
  });

  test("cancel restores the source template", async ({ page }) => {
    await page.goto("/");
    await seedDeck(page);
    const before = await titlePx(page);
    const name = (await page.getByRole("button", { name: /^テンプレート：/ }).textContent()) ?? "";
    const panel = await openAdjust(page);
    await panel.getByRole("slider", { name: "タイトル" }).fill("50");
    await expect.poll(() => titlePx(page), { timeout: 10_000 }).toBeLessThan(before * 0.8);

    await panel.getByRole("button", { name: "キャンセル" }).click();
    await expect(panel).toBeHidden();
    await expect.poll(() => titlePx(page), { timeout: 10_000 }).toBe(before);
    await expect(page.getByRole("button", { name: /^テンプレート：/ })).toHaveText(name);
  });

  test("#860: a new accent colour reaches the preview; a hard-to-read one warns and can be fixed", async ({ page }) => {
    await page.goto("/");
    await seedDeck(page);
    const panel = await openAdjust(page);
    const accent = panel.getByRole("group", { name: "アクセントの色" });
    const original = accent.getByRole("button", { name: /元の色/ });
    await expect(original).toHaveAttribute("aria-pressed", "true");
    const css = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
    /** Elements outside the band painted (fill or text) in this colour. */
    const painted = (hex: string) =>
      page.evaluate(([c, h]) => [...document.querySelectorAll("body *")].filter((e) => {
        if (e.closest('section[aria-label="テンプレート調整"]')) return false;
        const s = getComputedStyle(e);
        return s.backgroundColor === c || s.color === c || s.backgroundImage.includes(c) || (e.getAttribute("fill") ?? "").toUpperCase() === h;
      }).length, [css(hex), hex.toUpperCase()]);

    const candidate = accent.getByRole("button").nth(1);
    const hex = ((await candidate.getAttribute("title")) ?? "").trim();
    expect(hex).toMatch(/^#[0-9A-F]{6}$/);
    expect(await painted(hex)).toBe(0);
    await candidate.click();
    await expect.poll(() => painted(hex), { timeout: 10_000 }).toBeGreaterThan(0);
    await expect(panel.getByRole("alert")).toBeHidden();

    const field = accent.getByRole("textbox", { name: "16 進" });
    await field.fill("#FFE000");
    await expect(panel.getByRole("alert")).toContainText("読みにくくなる枠");
    await panel.getByRole("button", { name: "読みやすい明るさに調整" }).click();
    await expect(panel.getByRole("alert")).toBeHidden();
    await expect(field).not.toHaveValue("#FFE000");

    await panel.getByRole("button", { name: "リセット" }).click();
    await expect(original).toHaveAttribute("aria-pressed", "true");
    await expect(panel.getByRole("button", { name: "調整を適用" })).toBeDisabled();
  });
});
