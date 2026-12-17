/**
 * #750（A 案・ユーザ裁定）: AI 協働中（collab-lock の collabEditLocked が真）でも、狭い窓で上部バーの 7 ボタンが重ならない。
 *  - 協働中の ✨ は広い窓では「✨ AI・協働編集中 ●」。狭い窓では「✨ AI ●」に縮め、「協働編集中」は説明（BarTip）と
 *    aria-label に残す（読み上げの名前は窓の幅で変わらない）。
 * ブラウザ版では協働ホストを起動できない（collab-panel-689.spec.ts と同じ事情）ので、協働中の判定を 1 か所で返す
 * collab-lock.ts の配信を「常に真」に差し替えて、実アプリの上部バーを協働中の状態で測る。
 * 既定状態の幅は topbar-width-713.spec.ts が測る（こちらは協働中だけ）。
 */
import { test, expect, type Page } from "@playwright/test";

async function forceCollab(page: Page) {
  await page.route(/\/src\/components\/collab-lock\.ts(\?.*)?$/, (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: "export function collabEditLocked() { return true; }\n",
    }),
  );
}

async function barBoxes(page: Page) {
  return page.getByTestId("top-bar").evaluate((bar) =>
    [...bar.querySelectorAll("button")].map((b) => {
      const r = b.getBoundingClientRect();
      return { text: (b as HTMLElement).innerText.trim(), left: r.left, right: r.right };
    }),
  );
}

const LABEL = {
  ja: { full: "✨ AI・協働編集中", short: "✨ AI", file: /^開く・保存・書き出し/ },
  en: { full: "✨ AI · Co-editing", short: "✨ AI", file: /^Open · Save · Export/ },
} as const;

for (const width of [640, 700, 740, 761, 861, 1280]) {
  for (const lang of ["ja", "en"] as const) {
    test(`top bar while co-editing at ${width}px (${lang}): 7 buttons, no overlap, ✨ label fits`, async ({ page }) => {
      await forceCollab(page);
      await page.setViewportSize({ width, height: 720 });
      await page.goto("/");
      const bar = page.getByTestId("top-bar");
      if (lang === "en") {
        await bar.getByRole("button", { name: "設定", exact: true }).click();
        await page.getByRole("button", { name: "EN", exact: true }).click();
        await page.keyboard.press("Escape");
      }
      await expect(bar.getByRole("button", { name: LABEL[lang].file })).toBeVisible();

      // 協働中の名前（aria-label）は窓の幅によらず「協働編集中」を含む。
      const ai = bar.getByRole("button", { name: LABEL[lang].full, exact: true });
      await expect(ai).toHaveCount(1);

      const boxes = (await barBoxes(page)).sort((a, b) => a.left - b.left);
      expect(boxes).toHaveLength(7);
      for (let i = 1; i < boxes.length; i++) {
        expect(boxes[i].left, `${boxes[i - 1].text} | ${boxes[i].text}`).toBeGreaterThanOrEqual(boxes[i - 1].right - 0.5);
      }
      expect(boxes[0].left).toBeGreaterThanOrEqual(0);
      expect(boxes[boxes.length - 1].right).toBeLessThanOrEqual(width);

      // 見えている文字: 760px 以下（ロゴの文字が隠れる幅）は「✨ AI ●」、広い窓（1280px）は「✨ AI・協働編集中 ●」。間の幅は
      // どちらでもよい（切り替わりは窓でなく 🎨＋✨ の空き幅で決まる）が、どちらかであること。● はどちらでも出る。
      // 760px 以下で長い文字に戻さないのは、狭めると文字が落ちるだけで戻らない（#741 のテンプレート名と同じ）ため。
      const visible = (await ai.evaluate((b) => (b as HTMLElement).innerText)).replace(/\s/g, "");
      const short = `${LABEL[lang].short}●`.replace(/\s/g, "");
      const full = `${LABEL[lang].full}●`.replace(/\s/g, "");
      if (width <= 760) expect(visible).toBe(short);
      else if (width >= 1280) expect(visible).toBe(full);
      else expect([short, full]).toContain(visible);
    });
  }
}
