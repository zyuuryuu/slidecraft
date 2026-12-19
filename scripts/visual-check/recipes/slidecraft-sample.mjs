/**
 * Recipe for `vcheck ui --setup`: open SlideCraft's bundled sample deck so the slide list, editor and
 * preview all have content. Run with `--storage slidecraft_onboarding_skip=1` to skip the welcome panel,
 * or leave it shown: this recipe clicks "サンプルを見る" either way (the panel or the file menu).
 */
export default async function (page) {
  const fromPanel = page.getByRole("button", { name: "サンプルを見る" });
  if (await fromPanel.isVisible().catch(() => false)) {
    await fromPanel.click();
  } else {
    await page.getByRole("button", { name: /開く・保存・書き出し/ }).click();
    await page.getByRole("menuitem", { name: /サンプル/ }).first().click();
  }
  // the preview renders asynchronously (fonts, figures); wait until a slide is listed and painted
  // the sample opens in the manuscript dialog; confirm it to land on the main editor
  const confirm = page.getByRole("button", { name: /スライドにする/ });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await page.getByText("スライドがありません").waitFor({ state: "detached", timeout: 15_000 });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);
}
