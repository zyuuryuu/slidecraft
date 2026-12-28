/**
 * dense-pages.test.tsx — 1 枚に 5〜8 要素（結論・数字の見出しつきの文・表・図・注記・出典）を置くページ。
 * どのテンプレートでも 1 枚に収まり、何も消えず、重ならず、図も文も読める大きさで残る。
 */
import React from "react";
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { arrangedLayout, findSlideLayout } from "../src/engine/body-arrange-layout";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { distillDeck } from "../src/engine/distill";
import { drawnSlide } from "../src/engine/group-draw";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { placementQuality } from "../src/engine/placement-quality";
import { generatePptx } from "../src/engine/placeholder-filler";
import { buildCatalog } from "../src/engine/template-catalog";
import { autoSelectLayout, loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { bodyPlaceholders, figureRegions } from "../src/engine/visual-placement";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const load = (f: string) => loadTemplate(new Uint8Array(readFileSync(resolve(DIR, f))));
const TECH = FILES.find((f) => f.includes("技術報告"))!;

const PAGES = {
  "見出し 2 つの文・表・グラフ・結論・注記・出典（7 要素）": `# 誤出荷の費用は集品と検品に 8 割が集まる

Takeaway: 集品と検品を先に直せば、費用の 6 割を減らせる

### 読み取り
- 集品の取り違えが 46% でもっとも多い
- 検品の見落としが 34% で続く

### 示唆
- 対策は 2 工程に絞り、梱包と仕分けは後に回す
- 効果は 3 か月ごとに件数で確かめる

| 工程 | 件数 | 割合 | 打ち手 |
| --- | ---: | ---: | --- |
| 集品 | 5,520 | 46% | 棚の表示を光で示す |
| 検品 | 4,080 | 34% | 重さの自動測定 |
| 梱包 | 1,200 | 10% | 現状のまま |

\`\`\`mermaid
xychart-beta
  x-axis [7月, 8月, 9月, 10月]
  bar [620, 640, 980, 1720]
\`\`\`

※ 件数は上期までの実績

Source: 出荷実績`,
  "文・分解の図・表・結論・注記・出典（6 要素）": `# 利益の減少は物流費が主因で、うち 7 割は残業と再配送

Takeaway: 残業と再配送を減らすことが近道である

- 物流費は 3 年で 9 億円増えた
- 残業は繁忙期の人手不足が原因である

\`\`\`mermaid
graph LR
  A[利益 -11] --> B[売上 -2]
  A --> C[物流費 +9]
  C --> D[残業 +4]
  C --> E[再配送 +2]
\`\`\`

| 要因 | 増加額 | 打ち手 |
| --- | ---: | --- |
| 残業 | 4.0 | 搬送ロボットを入れる |
| 再配送 | 2.3 | 検品を自動にする |

※ 金額は億円

Source: 管理会計の資料`,
  "文・グラフ 3 つ・注記・出典（6 要素）": `# 東西 2 拠点はどの数字を見ても優先度が高い

- 出荷量は 2 拠点で全体の 58% を占める
- 残業は 44 時間を超える

${[[560, 410, 260], [46, 44, 35], [31, 28, 22]].map((v) => `\`\`\`mermaid\nxychart-beta\n  x-axis [東, 西, 中]\n  bar [${v.join(", ")}]\n\`\`\``).join("\n\n")}

※ 東は東日本、西は西日本

Source: 出荷実績、勤怠の記録`,
} as const;
const deckOf = (page: string) => parseMd(`# 表紙\n\n---\n\n${page}\n\n---\n\n# 次\n\n- 終わり`);

function drawn(t: TemplateData, page: string) {
  const deck = deckOf(page), stored = deck.slides[1];
  const layout = findSlideLayout(t, stored, autoSelectLayout(stored, 1, 3, buildCatalog(t)))!;
  return { deck, stored, slide: drawnSlide(stored, layout), layout };
}
const LOST = ["unbound-content", "visual-shadowed-content", "visual-collision", "figure-dropped", "table-overflow", "body-overflow", "body-box-overflow", "diagram-node-shrink"];
type Rect = { x: number; y: number; w: number; h: number };
const apart = (a: Rect, b: Rect) => a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01;

describe("5〜8 要素のページ", () => {
  it.each(FILES.flatMap((f) => Object.keys(PAGES).map((p) => [f, p] as const)))("%s: %s", async (f, name) => {
    const t = await load(f);
    const { deck, slide, layout } = drawn(t, PAGES[name as keyof typeof PAGES]);
    // 1 枚のまま
    expect(distillDeck(deck, buildCatalog(t), t.layouts).slides).toHaveLength(3);
    // 何も消えず、あふれない
    const issues = diagnoseDeck(deck, buildCatalog(t), t.layouts, t.themeColors, t.themeFonts).filter((i) => i.slideIndex === 1);
    expect(issues.filter((i) => LOST.includes(i.id!)).map((i) => i.message)).toEqual([]);
    // 図と表のすべてに枠があり、文の枠とも重ならない
    const regions = figureRegions(slide, layout.placeholders);
    expect(regions.length).toBeGreaterThanOrEqual(2);
    expect(regions.every((r) => r.ph)).toBe(true);
    const boxes = bodyPlaceholders(layout.placeholders).map((p) => p.style);
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(apart(a, b)).toBe(true)));
  });

  it("プレビューと書き出しに、同じ文・表・注記が出る", async () => {
    const t = await load(TECH);
    const { deck, stored, layout } = drawn(t, Object.values(PAGES)[0]);
    const zip = await JSZip.loadAsync(await generatePptx(deck, t));
    const xml = await zip.file("ppt/slides/slide2.xml")!.async("string");
    const html = renderToStaticMarkup(<SlideCard slide={stored} slideIndex={1} layout={layout} masterBgColor={t.masterBgColor} themeColors={t.themeColors} themeFonts={t.themeFonts} scale={96} />);
    const plain = (s: string) => s.replace(/<[^>]+>/g, "");
    for (const word of ["読み取り", "示唆", "重さの自動測定", "※ 件数は上期までの実績", "出典：出荷実績"]) {
      expect(plain(xml)).toContain(word);
      expect(plain(html)).toContain(word);
    }
  });

  it("原稿は描き方に左右されず、そのまま読み戻せる", () => {
    const md = serializeMd(deckOf(Object.values(PAGES)[0]));
    expect(md).toContain("※ 件数は上期までの実績");
    expect(serializeMd(parseMd(md))).toBe(md);
  });
});

describe("図と文の置き方の選び方", () => {
  const CHART = "```mermaid\nxychart-beta\n  x-axis [1月, 2月, 3月, 4月, 5月, 6月]\n  bar [1, 2, 3, 4, 5, 6]\n```";
  it("広く浅い枠より、読める大きさで描ける枠のほうを高く評価する", async () => {
    const t = await load(TECH);
    const { slide, layout } = drawn(t, `# 題名\n\n- 短い文\n\n${CHART}`);
    const text = slide.placeholders.find((p) => p.idx === "1")!.paragraphs;
    const good = placementQuality(slide, layout, text);
    const squeezed = placementQuality(slide, { placeholders: layout.placeholders.map((p) => (p === figureRegions(slide, layout.placeholders)[0].ph ? { ...p, style: { ...p.style, h: 0.9 } } : p)) }, text);
    expect(good.textFits).toBe(true);
    expect(good.fails).toBe(0);
    expect(squeezed.fails + (squeezed.quality < good.quality ? 1 : 0)).toBeGreaterThan(0);
  });
  it.each(FILES)("%s: 短い文とグラフ 1 つのページは、今までの置き方のまま", async (f) => {
    const t = await load(f);
    const { slide, layout } = drawn(t, `# 題名\n\n- クラウドが伸びた\n- 保守は横ばい\n\n${CHART}`);
    expect(arrangedLayout(slide, layout)).toBe(layout); // 2 度目に通しても変わらない
    expect(layout.sectionsOf).toBeUndefined();
  });
});
