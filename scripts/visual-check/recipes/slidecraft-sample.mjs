/**
 * Recipe for `vcheck ui --setup`: open SlideCraft's bundled sample deck so the slide list, editor and
 * preview all have content (via 「サンプルを見る」 on the start screen, #980).
 */
export default async function (page) {
  await page.getByRole("button", { name: "サンプルを見る" }).click();
  // the preview renders asynchronously (fonts, figures); wait until a slide is listed and painted
  // the sample opens in the manuscript dialog; confirm it to land on the main editor
  const confirm = page.getByRole("button", { name: /スライドにする/ });
  if (await confirm.isVisible().catch(() => false)) await confirm.click();
  await page.getByTestId("start-screen").waitFor({ state: "detached", timeout: 15_000 });
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(500);
}
