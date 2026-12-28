/**
 * uat-955-957-958.test.tsx — 満杯の原稿（samples/full）で見つかった 3 件。
 *  #955 画像を 2×2 に並べると、上段の説明文が下段の画像に隠れる。
 *  #957 本文の横に置いた円グラフの凡例と割合が約 4pt になる。
 *  #958 マガジンの文字の枠が飾りの円に重なる。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard, SLIDE_H } from "../src/components/SlidePreview";
import { parseMd } from "../src/engine/md-parser";
import { loadTemplate, autoSelectLayout, findLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { generatePptx } from "../src/engine/placeholder-filler";
import { planSlideFigures } from "../src/engine/slide-figure-ooxml";
import { imageCaption } from "../src/engine/image-caption";
import { drawnImage, figureRegions, slideImageEditGeometry } from "../src/engine/visual-placement";
import { computePieLayout } from "../src/engine/diagram-pie";
import { paintDiagram } from "../src/engine/diagram-painter";
import { nativeChartRect, chartSpecToNativeChart } from "../src/engine/pptx-native-chart";
import { DEFAULT_THEME } from "../src/engine/theme";
import { estTextWidth, fitTransform, type Box, type DrawTarget } from "../src/engine/draw-target";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";

const DIR = resolve(__dirname, "../public/templates/slide");
const bundled: Array<{ name: string; tpl: TemplateData }> = [];
beforeAll(async () => {
  for (const f of readdirSync(DIR).filter((x) => x.endsWith(".pptx"))) bundled.push({ name: f, tpl: await loadTemplate(readFileSync(resolve(DIR, f))) });
});
const hit = (a: Box, b: Box, e = 0.01) => a.x < b.x + b.w - e && b.x < a.x + a.w - e && a.y < b.y + b.h - e && b.y < a.y + a.h - e;

// ── #955 ──

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const grid = (alts: string[], attr = "{ar=1.6 fit=cover}") => parseMd(`# 四つの風景\n\n${alts.map((a) => `![${a}](${PNG})${attr}`).join("\n")}\n`);
const ALTS = ["港の朝市", "棚田の小道", "灯台の丘", "夕暮れの食堂"];
const GRID = "Gallery.4Image.Grid";

describe("#955 2×2 の画像の説明文は、ほかの画像に隠れない", () => {
  it("4 枚の説明文が、どの画像とも重ならない（cover・contain）", () => {
    const withGrid = bundled.filter((b) => b.tpl.layouts.some((l) => l.name === GRID));
    expect(withGrid.length).toBeGreaterThanOrEqual(3);
    for (const { name, tpl } of withGrid) for (const attr of ["{ar=1.6 fit=cover}", "{ar=1.6}", "{ar=3}"]) {
      const { images } = planSlideFigures(grid(ALTS, attr).slides[0], findLayout(tpl, GRID)!.placeholders);
      expect(images).toHaveLength(4);
      const drawn = images.map((i) => drawnImage(i.image, i.box).rect);
      const caps = images.map((i) => imageCaption(i.image, i.box)!.rect);
      caps.forEach((c, i) => {
        drawn.forEach((d, j) => expect(hit(c, d), `${name} ${attr} 説明${i} × 画像${j}`).toBe(false));
        caps.forEach((d, j) => { if (i !== j) expect(hit(c, d)).toBe(false); });
      });
    }
  });
  it("説明文の無い画像と、下に余白のある画像の枠は変わらない", () => {
    for (const { tpl } of bundled) for (const layout of tpl.layouts.filter((l) => l.name.startsWith("Gallery."))) {
      const boxes = (alts: string[]) => figureRegions(grid(alts).slides[0], layout.placeholders).map((r) => r.ph);
      const n = layout.name === GRID ? 4 : 2;
      boxes(ALTS.slice(0, n).map(() => "")).forEach((ph) => expect(layout.placeholders).toContain(ph));
      const captioned = boxes(ALTS.slice(0, n));
      captioned.slice(n === 4 ? 2 : 0).forEach((ph) => expect(layout.placeholders).toContain(ph)); // 下段・横並び
    }
  });
  it("プレビュー・PPTX・編集の起点が同じ枠を読む", async () => {
    const { tpl } = bundled.find((b) => b.name.includes("Campaign"))!;
    const deck = grid(ALTS);
    const slide = { ...deck.slides[0], layout: GRID };
    const layout = findLayout(tpl, GRID)!;
    const { images } = planSlideFigures(slide, layout.placeholders);
    const cap = imageCaption(images[0].image, images[0].box)!.rect;
    const html = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={0} totalSlides={1} layout={layout} masterBgColor={tpl.masterBgColor} scale={96} exportMode />);
    expect(html).toContain(`top:${(cap.y / SLIDE_H) * 100}%`);
    expect(html).toContain(`height:${(images[0].box.h / SLIDE_H) * 100}%`);
    const xml = await (await JSZip.loadAsync(await generatePptx({ ...deck, slides: [slide] }, tpl))).file("ppt/slides/slide1.xml")!.async("string");
    expect(xml).toContain(`y="${Math.round(cap.y * 914400)}"`);
    expect(slideImageEditGeometry(slide, layout.placeholders)!.box!.h).toBeCloseTo(images[0].box.h, 9);
  });
});

// ── #957 ──

const pie = (items: Array<[string, number]>): DiagramSpec => DiagramSpecSchema.parse({ type: "pie", edges: [], nodes: items.map(([label, value], i) => ({ id: `n${i}`, label, value })) });
const BUDGET = pie([["地図と道の整備", 1900], ["夕暮れの食堂", 1550], ["切符と荷物の配送", 1300], ["広告と動画", 1450], ["調査と事務局", 600]]);
const PIES: Array<[string, DiagramSpec]> = [
  ["5 項目", BUDGET],
  ["2 項目", pie([["はい", 7], ["いいえ", 3]])],
  ["8 項目・細い扇あり", pie([["東京", 30], ["大阪", 22], ["名古屋", 15], ["福岡", 11], ["札幌", 8], ["仙台", 6], ["広島", 4], ["その他", 4]])],
  ["長い項目名", pie([["窓口での相談と電話での問い合わせ対応", 40], ["申請書類の審査と差し戻し", 35], ["システムの保守", 25]])],
];
function draw(spec: DiagramSpec, region?: Box) {
  const texts: Array<{ text: string; pt: number; box: Box; ink: Box }> = [];
  const shapes: Box[] = [];
  let circle: Box | undefined;
  const t: DrawTarget = {
    background() {}, beginGroup() {}, endGroup() {}, line() {},
    wedge: (cx, cy, r) => { circle = { x: cx - r, y: cy - r, w: 2 * r, h: 2 * r }; },
    shape: (_k, b) => { shapes.push(b); },
    text: (runs, box, o) => {
      const pt = runs[0].fontSize, w = estTextWidth(runs[0].text, pt) / 72, h = pt / 72;
      texts.push({ text: runs[0].text, pt, box, ink: { x: o.align === "center" ? box.x + (box.w - w) / 2 : box.x, y: box.y + (box.h - h) / 2, w, h } });
    },
  };
  paintDiagram(t, spec, { omitTitle: true, region });
  return { texts, shapes, circle: circle! };
}
/** 同梱テンプレの、本文と並べる 2 枠のレイアウトの枠すべて。 */
const twoBoxRegions = () => bundled.flatMap(({ name, tpl }) => tpl.layouts
  .filter((l) => /^(Column\.2Body|Chart\.2Chart|Chart\.1Chart\.Single\+1Analysis)/.test(l.name))
  .flatMap((l) => l.placeholders.filter((p) => ["1", "2"].includes(p.idx)).map((p) => [`${name} ${l.name}#${p.idx}`, { x: p.style.x, y: p.style.y, w: p.style.w, h: p.style.h }] as const)));

describe("#957 2 枠の片側に置いた円グラフの文字が読める", () => {
  it("5 項目: 凡例と割合の文字が 9pt 以上", () => {
    const regions = twoBoxRegions();
    expect(regions.length).toBeGreaterThan(20);
    for (const [name, region] of regions) expect(Math.min(...draw(BUDGET, region).texts.map((t) => t.pt)), name).toBeGreaterThanOrEqual(9);
  });
  it.each(PIES)("%s: 枠の中に収まり、文字どうし・円と凡例が重ならず、全項目の凡例がある", (_n, spec) => {
    for (const [name, region] of twoBoxRegions()) {
      const { texts, shapes, circle } = draw(spec, region);
      const inside = (b: Box) => b.x >= region.x - 1e-6 && b.y >= region.y - 1e-6 && b.x + b.w <= region.x + region.w + 1e-6 && b.y + b.h <= region.y + region.h + 1e-6;
      for (const b of [circle, ...shapes, ...texts.map((t) => t.ink)]) expect(inside(b), name).toBe(true);
      const legend = texts.filter((t) => !t.text.endsWith("%"));
      expect(legend).toHaveLength(spec.nodes.length);
      for (const l of legend) {
        expect(hit(l.ink, circle), `${name} ${l.text}`).toBe(false);
        expect(l.ink.w, `${name} ${l.text}`).toBeLessThanOrEqual(l.box.w + 1e-6);
      }
      for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) expect(hit(texts[i].ink, texts[j].ink), `${name} ${texts[i].text} × ${texts[j].text}`).toBe(false);
    }
  });
  it("円が小さくなりすぎない（直径は枠の短い辺の 4 割以上）", () => {
    for (const [name, region] of twoBoxRegions()) expect(draw(BUDGET, region).circle.w, name).toBeGreaterThanOrEqual(0.4 * Math.min(region.w, region.h));
  });
  it("枠なしの配置は変わらない。横長の枠では凡例を右に置き、文字を 12pt 以上で描く（低い枠は #964）", () => {
    const { legend: _l, ...full } = computePieLayout(BUDGET, 0.8);
    expect(_l.every((x) => x.x === full.legendX)).toBe(true);
    for (const fit of [{ w: 12.43, h: 5.24 }, { w: 12.1, h: 4.9 }]) {
      expect(computePieLayout(BUDGET, 0.8, fit).legendBelow).toBe(false);
      expect(Math.min(...draw(BUDGET, { x: 0.6, y: 1.4, ...fit }).texts.map((t) => t.pt))).toBeGreaterThanOrEqual(12);
    }
  });
  it("編集できるグラフ（charts: native）も同じ枠に、凡例を同じ側に置く", () => {
    const narrow = { x: 7, y: 1.2, w: 3.1, h: 5.2 }, square = { x: 7, y: 1.7, w: 7.1, h: 4.4 };
    expect(computePieLayout(BUDGET, 0.8, narrow).legendBelow).toBe(true);
    expect(computePieLayout(BUDGET, 0.8, square).legendBelow).toBe(false);
    expect(chartSpecToNativeChart(BUDGET, DEFAULT_THEME, narrow)!.options.legendPos).toBe("b");
    expect(chartSpecToNativeChart(BUDGET, DEFAULT_THEME, square)!.options.legendPos).toBe("r");
    for (const region of [narrow, square]) {
      const rect = nativeChartRect(BUDGET, region)!, { circle } = draw(BUDGET, region);
      expect(circle.x).toBeGreaterThanOrEqual(rect.x - 1e-6);
      expect(circle.x + circle.w).toBeLessThanOrEqual(rect.x + rect.w + 1e-6);
      expect(rect.x + rect.w).toBeLessThanOrEqual(region.x + region.w + 1e-6);
    }
  });
});

// ── #964 ──

describe("#964 横長で低い枠の円グラフの文字が読める", () => {
  const LOW: Box[] = [{ x: 0.6, y: 4.3, w: 12.1, h: 2.5 }, { x: 0.6, y: 4, w: 12.1, h: 3.2 }, { x: 3.4, y: 4, w: 9.4, h: 2.5 }, { x: 0.6, y: 3, w: 12.1, h: 4 }, { x: 1, y: 4, w: 5.6, h: 2.6 }];
  const MANY = pie(["東京", "大阪", "名古屋", "福岡", "札幌", "仙台", "広島", "金沢", "高松", "那覇"].map((l, i) => [l, 20 - i]));
  it.each([...PIES, ["10 項目", MANY] as [string, DiagramSpec]])("%s: 文字が 9pt 以上・枠の中・重なりなし・全項目の凡例", (_n, spec) => {
    for (const region of LOW) {
      const name = JSON.stringify(region);
      const { texts, shapes, circle } = draw(spec, region);
      expect(Math.min(...texts.map((t) => t.pt)), name).toBeGreaterThanOrEqual(9);
      for (const b of [circle, ...shapes, ...texts.map((t) => t.ink)]) {
        expect(b.x >= region.x - 1e-6 && b.y >= region.y - 1e-6 && b.x + b.w <= region.x + region.w + 1e-6 && b.y + b.h <= region.y + region.h + 1e-6, name).toBe(true);
      }
      const legend = texts.filter((t) => !t.text.endsWith("%"));
      expect(legend).toHaveLength(spec.nodes.length);
      for (const l of legend) expect(hit(l.ink, circle), `${name} ${l.text}`).toBe(false);
      for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) expect(hit(texts[i].ink, texts[j].ink), `${name} ${texts[i].text} × ${texts[j].text}`).toBe(false);
      expect(circle.w, name).toBeGreaterThanOrEqual(0.6 * region.h);
    }
  });
  it("編集できるグラフの枠は、凡例の段数ぶんの幅を含み、枠からはみ出さない", () => {
    for (const region of LOW) {
      const lay = computePieLayout(MANY, 0.8, region), rect = nativeChartRect(MANY, region)!;
      expect(lay.legendBelow).toBe(false);
      expect(rect.x).toBeGreaterThanOrEqual(region.x - 1e-6);
      expect(rect.x + rect.w).toBeLessThanOrEqual(region.x + region.w + 1e-6);
      expect(rect.x + rect.w).toBeGreaterThan(fitTransform(lay.bbox, region).offsetX + Math.max(...lay.legend.map((l) => l.x)));
    }
  });
});

// ── #958 ──

describe("#958 マガジンの文字の枠は、飾りの円に重ならない", () => {
  it("全レイアウト: 文字の枠と円の矩形が重ならない", () => {
    const { tpl } = bundled.find((b) => b.name.includes("マガジン"))!;
    let circles = 0;
    for (const l of tpl.layouts) for (const d of l.decorations.filter((x) => x.prst === "ellipse")) {
      circles++;
      for (const p of l.placeholders) expect(hit(p.style, d), `${l.name} ${p.name}`).toBe(false);
    }
    expect(circles).toBeGreaterThanOrEqual(5);
  });
  it("ステートメントのスライドの選択は変わらない", () => {
    const { tpl } = bundled.find((b) => b.name.includes("マガジン"))!;
    const deck = parseMd("# 表紙\n\n---\n\n<!-- statement -->\n# 一文\n\n補足");
    expect(autoSelectLayout(deck.slides[1], 1, 2, buildCatalog(tpl))).toBe("Statement.1Message.Single");
  });
});
