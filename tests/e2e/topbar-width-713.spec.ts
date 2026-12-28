/**
 * #713（所見 6・7 の幅確認）: 狭い窓（760px 未満）でも上部バーが崩れない — 実ブラウザの寸法で測る。
 *  - 6 つのボタンが互いに重ならず、窓の中に収まる。
 * 🎨 テンプレートは #843 で 📁 ファイルの中に入り、名前はプレビューの見出しに出る: 見出しの中に収まり、狭いときは前置きが先に
 * 落ち、名前は省略記号で切れる。読み上げの名前は幅によらず「テンプレート：<名前>」。
 * jsdom ではレイアウトを測れないので e2e に置く（単体テストは tests/ux-findings-713.test.tsx・tests/topbar-min-width-741.test.tsx）。
 */
import { test, expect, type Page } from "@playwright/test";
import { seedDeck } from "./_seed";

async function barBoxes(page: Page) {
  return page.getByTestId("top-bar").evaluate((bar) =>
    [...bar.querySelectorAll("button")].map((b) => {
      const r = b.getBoundingClientRect();
      return { text: (b.textContent ?? "").trim(), left: r.left, right: r.right };
    }),
  );
}

for (const width of [640, 700, 740, 861, 1280]) {
  for (const lang of ["ja", "en"] as const) {
    test(`top bar at ${width}px (${lang}): 6 buttons, no overlap, all inside the window`, async ({ page }) => {
      await page.setViewportSize({ width, height: 720 });
      await page.goto("/");
      const bar = page.getByTestId("top-bar");
      if (lang === "en") {
        await bar.getByRole("button", { name: "設定", exact: true }).click();
        await page.getByRole("button", { name: "EN", exact: true }).click();
        await page.keyboard.press("Escape");
      }
      await expect(bar.getByRole("button", { name: lang === "ja" ? /^📁 ファイル/ : /^📁 File/ })).toBeVisible();

      const boxes = (await barBoxes(page)).sort((a, b) => a.left - b.left);
      expect(boxes).toHaveLength(6);
      for (let i = 1; i < boxes.length; i++) {
        expect(boxes[i].left, `${boxes[i - 1].text} | ${boxes[i].text}`).toBeGreaterThanOrEqual(boxes[i - 1].right - 0.5);
      }
      expect(boxes[0].left).toBeGreaterThanOrEqual(0);
      expect(boxes[boxes.length - 1].right).toBeLessThanOrEqual(width);
    });
  }
}

for (const width of [640, 900, 1280, 1920]) {
  test(`template name above the preview at ${width}px: inside its header, never on top of the title`, async ({ page }) => {
    await page.goto("/");
    await seedDeck(page);
    await page.setViewportSize({ width, height: 720 });
    const name = page.getByRole("button", { name: "テンプレート：技術報告 スタンダード水色", exact: true });
    await expect(name).toBeVisible();
    const m = await name.evaluate((b) => {
      const header = b.closest("[class*='@container/preview']")!;
      const box = (e: Element) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; };
      const [, prefix, text] = [...b.children].map((c) => c.getBoundingClientRect().width);
      return { header: box(header), title: box(header.firstElementChild!), b: box(b), prefix, text };
    });
    expect(m.b.left).toBeGreaterThanOrEqual(m.title.right - 0.5);
    expect(m.b.right).toBeLessThanOrEqual(m.header.right + 0.5);
    expect(m.b.bottom - m.b.top).toBeGreaterThanOrEqual(24); // WCAG 2.2 2.5.8
    expect(m.text).toBeGreaterThan(24); // two characters or more: a cut name shows that it is cut
    if (width >= 1920) expect(m.prefix).toBeGreaterThan(0);
  });
}
