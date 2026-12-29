/**
 * start-screen-980.spec.ts — #980: スライドが 0 枚のとき、空の 3 枠の代わりに始め方 3 つを出す。どれも合う画面を開き、
 * スライドが 1 枚でもあれば出ない。以前の初回の案内（#259）はこの画面に 1 つにまとめた（重ねて出さない）。
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import { test, expect } from "@playwright/test";
import { seedDeck } from "./_seed";

test.beforeEach(async ({ page }) => { await page.goto("/"); });

test("0 slides: three ways to start, no empty panes, no dialog on top; the top bar stays", async ({ page }) => {
  const start = page.getByTestId("start-screen");
  await expect(start.locator("[data-start]")).toHaveText([/^AI で作成/, /^原稿を貼り付け/, /^ファイルを開く/]);
  await expect(start.locator(".bg-accent")).toHaveCount(1); // the main one is 「AI で作成」
  await expect(start.locator("[data-start=withAi]")).toHaveClass(/bg-accent/);
  await expect(page.locator(".cursor-col-resize")).toHaveCount(0);
  await expect(page.locator("[role=dialog]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /📁 ファイル/ })).toBeVisible();
});

test("AI で作成 opens ✨ AI", async ({ page }) => {
  await page.locator("[data-start=withAi]").click();
  // The browser build has no AI app to connect → the in-app AI (the desktop build opens the connect drawer).
  await expect(page.getByTestId("ai-hub")).toBeVisible();
});

test("原稿を貼り付け opens the draft editor", async ({ page }) => {
  await page.locator("[data-start=paste]").click();
  await expect(page.getByRole("dialog", { name: /^原稿入力/ })).toBeVisible();
});

test("ファイルを開く takes a PowerPoint file (→ the template) or a project (→ its slides)", async ({ page }) => {
  // A real project file, saved by the app itself.
  await seedDeck(page);
  await page.waitForTimeout(1500); // the template finishes loading → it goes into the project file
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: /📁 ファイル/ }).click();
  await page.getByRole("menuitem", { name: /プロジェクトを保存/ }).click();
  const project = await (await saved).path();
  await page.reload();

  const pick = async (name: string, buffer: Buffer) => {
    const chooser = page.waitForEvent("filechooser");
    await page.locator("[data-start=open]").click();
    const c = await chooser;
    expect(await c.element().getAttribute("accept")).toBe(".scft,.pptx,.potx");
    await c.setFiles({ name, mimeType: "application/octet-stream", buffer });
  };
  const template = resolve("tests/fixtures/templates/技術報告_スタンダード水色_全レイアウト見本.pptx");
  await pick("わが社の型.pptx", readFileSync(template));
  await expect(page.getByTestId("notice-slot").getByText("取り込み結果")).toBeVisible({ timeout: 15000 });
  await page.getByRole("button", { name: /📁 ファイル/ }).click();
  await expect(page.getByRole("menuitem", { name: /🎨 テンプレート….*わが社の型/ })).toBeVisible(); // #843
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("start-screen")).toBeVisible(); // a template alone has no slides yet

  await pick("deck.scft", readFileSync(project));
  await expect(page.getByTestId("start-screen")).toHaveCount(0);
  await expect(page.locator("[data-slide-idx]")).toHaveCount(5);
});

test("サンプルを表示 puts the sample in the draft editor", async ({ page }) => {
  await page.getByRole("button", { name: "サンプルを表示" }).click();
  await expect(page.getByRole("dialog", { name: /^原稿入力/ }).locator(".cm-content")).not.toBeEmpty();
});

test("the words follow the language; with a slide the start screen is gone", async ({ page }) => {
  await page.getByRole("button", { name: "設定", exact: true }).click();
  await page.getByRole("button", { name: "EN", exact: true }).click();
  await expect(page.locator("[data-start]")).toHaveText([/^Create with AI/, /^Paste a manuscript/, /^Open a file/]);
  await page.getByRole("button", { name: "JA", exact: true }).click();
  await page.keyboard.press("Escape");
  await seedDeck(page);
  await expect(page.getByTestId("start-screen")).toHaveCount(0);
  await expect(page.locator(".cursor-col-resize")).toHaveCount(2);
});
