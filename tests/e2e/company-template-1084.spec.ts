/**
 * company-template-1084.spec.ts — 会社のテンプレートが内蔵のものに置き換わらないこと（#1084・#1085）と、.potx を画面から
 * 取り込めること（#1092）。見た目ではなく、保存した .scft の中のテンプレートのテーマで確かめる。
 */
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { test, expect, type Page } from "@playwright/test";
import { seedDeck } from "./_seed";

const COMPANY = readFileSync(resolve("tests/fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx"));
const DEFAULT_TEMPLATE = "**/templates/slide/**"; // the only built-in fetched at startup is the default one
const theme = async (pptx: Uint8Array) => (await JSZip.loadAsync(pptx)).file("ppt/theme/theme1.xml")!.async("string");

/** 📁 ファイル → プロジェクトを保存 → the file's bytes. */
async function saveProject(page: Page): Promise<Buffer> {
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: /📁 ファイル/ }).click();
  await page.getByRole("menuitem", { name: /プロジェクトを保存/ }).click();
  return readFileSync(await (await saved).path());
}
const themeInside = async (scft: Buffer) => theme(await (await JSZip.loadAsync(scft)).file("template.pptx")!.async("uint8array"));

async function openFromStart(page: Page, name: string, buffer: Buffer) {
  const chooser = page.waitForEvent("filechooser");
  await page.locator("[data-start=open]").click();
  await (await chooser).setFiles({ name, mimeType: "application/octet-stream", buffer });
}
const templateName = (page: Page) => page.getByRole("button", { name: /^テンプレート：/ });

/** A company deck, saved as .scft, and the app opened again from scratch. */
async function companyProject(page: Page): Promise<Buffer> {
  await page.goto("/");
  await openFromStart(page, "わが社の型.pptx", COMPANY);
  await expect(page.getByTestId("notice-slot").getByText("取り込み結果")).toBeVisible({ timeout: 15_000 });
  await seedDeck(page);
  const scft = await saveProject(page);
  expect(await themeInside(scft)).toBe(await theme(COMPANY));
  await page.reload();
  return scft;
}

test("#1084: adjusting a reopened deck starts from its own template, and cancel gives it back", async ({ page }) => {
  const scft = await companyProject(page);
  await page.waitForTimeout(1000); // the default template is in
  await openFromStart(page, "other.scft", scft); // a second document: the empty tab from the start is not shown beside a file
  await expect(templateName(page)).toHaveText(/わが社の型/);
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /📁 ファイル/ }).click();
  await page.getByRole("menuitem", { name: /プロジェクトを開く/ }).click();
  await (await chooser).setFiles({ name: "deck.scft", mimeType: "application/octet-stream", buffer: scft });
  const tabs = page.locator("div.cursor-pointer[title]");
  await expect(tabs).toHaveCount(2);

  await templateName(page).click();
  await page.getByRole("dialog", { name: "テンプレート" }).getByRole("button", { name: /テンプレート調整/ }).click();
  const panel = page.getByRole("region", { name: "テンプレート調整" });
  await panel.getByRole("slider", { name: "タイトル" }).fill("150");
  await expect(templateName(page)).toHaveText(/わが社の型（調整）/, { timeout: 10_000 });
  expect(await themeInside(await saveProject(page))).toBe(await theme(COMPANY)); // only the sizes changed

  // The other tab keeps its own template name; the band belongs to the deck being adjusted.
  await tabs.nth(0).click();
  await expect(panel).toBeHidden();
  await tabs.nth(1).click();
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("slider", { name: "タイトル" })).toHaveValue("150"); // what was set is still there

  await panel.getByRole("button", { name: "キャンセル" }).click();
  await expect(panel).toBeHidden();
  await expect(templateName(page)).toHaveText(/わが社の型$/);
  const after = await JSZip.loadAsync(await saveProject(page));
  const before = await JSZip.loadAsync(scft);
  const master = async (z: JSZip) => (await JSZip.loadAsync(await z.file("template.pptx")!.async("uint8array"))).file("ppt/slideMasters/slideMaster1.xml")!.async("string");
  expect(await master(after)).toBe(await master(before));
});

test("#1085: a file opened while the default template is still loading keeps its own template", async ({ page }) => {
  const scft = await companyProject(page);
  for (const [name, file] of [["deck.scft", scft], ["わが社の型.pptx", COMPANY]] as const) {
    let release = () => {};
    const held = new Promise<void>((r) => { release = r; });
    await page.route(DEFAULT_TEMPLATE, async (route) => { await held; await route.continue(); });
    await page.reload();
    await openFromStart(page, name, file);
    if (name.endsWith(".scft")) await expect(page.getByTestId("start-screen")).toHaveCount(0);
    else await expect(page.getByTestId("notice-slot").getByText("取り込み結果")).toBeVisible({ timeout: 15_000 });
    const loaded = page.waitForResponse(DEFAULT_TEMPLATE);
    release();
    await (await loaded).finished();
    await page.waitForTimeout(1500); // the default is read and offered
    if (name.endsWith(".pptx")) await seedDeck(page);
    await expect(templateName(page)).toHaveText(/わが社の型/);
    expect(await themeInside(await saveProject(page)), name).toBe(await theme(COMPANY));
    await page.unroute(DEFAULT_TEMPLATE);
  }
});

test("#1092: a .potx can be picked and imported; its name drops the extension", async ({ page }) => {
  const zip = await JSZip.loadAsync(COMPANY);
  const ct = await zip.file("[Content_Types].xml")!.async("string");
  zip.file("[Content_Types].xml", ct.replace("presentationml.presentation.main+xml", "presentationml.template.main+xml"));
  const potx = await zip.generateAsync({ type: "nodebuffer" });
  await page.goto("/");
  await page.waitForTimeout(1000);
  const chooser = page.waitForEvent("filechooser");
  await page.locator("[data-start=open]").click();
  expect(await (await chooser).element().getAttribute("accept")).toBe(".scft,.pptx,.potx");
  await (await chooser).setFiles({ name: "わが社の型.potx", mimeType: "application/octet-stream", buffer: potx });
  await expect(page.getByTestId("notice-slot").getByText("取り込み結果")).toBeVisible({ timeout: 15_000 });
  await seedDeck(page);
  await expect(templateName(page)).toHaveText(/わが社の型$/);

  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: /📁 ファイル/ }).click();
  await page.getByRole("menuitem", { name: /PPTX/ }).first().click();
  const out = await JSZip.loadAsync(readFileSync(await (await saved).path()));
  expect(await out.file("[Content_Types].xml")!.async("string")).toContain("presentationml.presentation.main+xml");
});
