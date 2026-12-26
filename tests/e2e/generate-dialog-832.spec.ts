/**
 * #832 — 原稿入力の「✨ AIで生成」は、原稿入力の上に重なるダイアログで開き、操作できる。
 * 以前は素の z-50 の div で、後から body 直下に描かれる原稿入力（Base UI の Portal）の裏に隠れていた。
 */
import { test, expect } from "@playwright/test";

test("#832 the AI generation dialog opens above the draft dialog, takes input, and Esc closes only it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "📝 原稿入力", exact: true }).click();
  const draft = page.getByRole("dialog", { name: /^原稿入力/ });
  await expect(draft).toBeVisible();
  await draft.getByRole("button", { name: /AIで生成/ }).click();

  const generate = page.getByRole("dialog", { name: "AIで生成" });
  const request = generate.locator("textarea").first();
  await request.click(); // Playwright fails here when another element would take the click
  await page.keyboard.type("新サービスの提案を3枚で");
  await expect(request).toHaveValue("新サービスの提案を3枚で");

  await page.keyboard.press("Escape");
  await expect(generate).toHaveCount(0);
  await expect(draft).toBeVisible(); // the manuscript being written is not dropped

  await draft.getByRole("button", { name: /AIで生成/ }).click();
  await expect(request).toHaveValue("新サービスの提案を3枚で"); // the request survives closing, as before
  await generate.getByRole("button", { name: "閉じる" }).first().click();
  await expect(generate).toHaveCount(0);
  await expect(draft).toBeVisible();
});
