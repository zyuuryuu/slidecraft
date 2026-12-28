/**
 * #918: 枠に収めるグラフ（xychart / radar）は、全体を縮めるのでなく枠の大きさで並べ直すので、軸や凡例の文字が
 * 小さくならない。KPI・シーケンスと同じ仕組み（layoutFit）。枠を渡さないときの配置は従来どおり。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { figureBackdrop } from "../src/engine/figure-backdrop";
import { overlaySvgOptions } from "../src/components/diagram-overlay-transform";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";
import { loadYaml } from "../src/engine/yaml-io";
import { paintDiagram } from "../src/engine/diagram-painter";
import { estTextWidth, type Box, type DrawTarget, type TextRun } from "../src/engine/draw-target";
import { TEXT_SCALE } from "../src/engine/figure-text";
import { nativeChartRect } from "../src/engine/pptx-native-chart";
import { planSlideFigures } from "../src/engine/slide-figure-ooxml";
import { renderDiagramToSvg } from "../src/engine/svg-writer";
import { loadTemplate, findLayout } from "../src/engine/template-loader";
import { parseMd } from "../src/engine/md-parser";

const xy = (n: number, o: { series?: number; label?: (i: number) => string; title?: string; ylabel?: string } = {}): DiagramSpec => DiagramSpecSchema.parse({
  type: "xychart", nodes: [], edges: [], title: o.title,
  xychart: {
    xlabel: "", ylabel: o.ylabel ?? "", ymin: 0, ymax: 100,
    categories: Array.from({ length: n }, (_, i) => o.label?.(i) ?? `${i + 1}月`),
    series: Array.from({ length: o.series ?? 1 }, (_, s) => ({ kind: s % 2 ? "line" : "bar", name: `系列${s + 1}`, values: Array.from({ length: n }, (_, i) => 20 + ((i * 17 + s * 9) % 70)) })),
  },
});
const radar = (n: number, series = 2, title?: string): DiagramSpec => DiagramSpecSchema.parse({
  type: "radar", nodes: [], edges: [], title,
  radar: { max: 5, axes: Array.from({ length: n }, (_, i) => `評価軸${i + 1}`), series: Array.from({ length: series }, (_, s) => ({ name: `系列${s + 1}`, values: Array.from({ length: n }, (_, i) => 1 + ((i + s) % 5)) })) },
});

type Drawn = { text: string; pt: number; box: Box; ink: Box };
/** Everything the painter draws: texts (with the estimated extent of the letters) and the shapes' bounds. */
function draw(spec: DiagramSpec, region?: Box): { texts: Drawn[]; bounds: Box[] } {
  const texts: Drawn[] = [];
  const bounds: Box[] = [];
  const t: DrawTarget = {
    background() {}, beginGroup() {}, endGroup() {}, wedge() {},
    shape: (_k, b) => { bounds.push(b); },
    line: (a, b) => { bounds.push({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }); },
    text: (runs: TextRun[], box, o) => {
      const pt = runs[0].fontSize;
      const w = Math.min(box.w, estTextWidth(runs[0].text, pt) / 72);
      const h = pt / 72;
      const x = o.align === "left" ? box.x : o.align === "right" ? box.x + box.w - w : box.x + (box.w - w) / 2;
      const ink = { x, y: box.y + (box.h - h) / 2, w, h };
      texts.push({ text: runs[0].text, pt, box, ink });
      bounds.push(ink);
    },
  };
  paintDiagram(t, spec, { omitTitle: true, region });
  return { texts, bounds };
}
const inside = (b: Box, f: Box) => b.x >= f.x - 1e-6 && b.y >= f.y - 1e-6 && b.x + b.w <= f.x + f.w + 1e-6 && b.y + b.h <= f.y + f.h + 1e-6;
const hit = (a: Box, b: Box) => a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;
const minPt = (d: Drawn[]) => Math.min(...d.map((t) => t.pt));

/** The third value: the smallest text allowed there (pt). A chart 2.5in high has no room for the 12pt of #1097. */
const REGIONS: [string, Box, number][] = [
  ["Pitch の本文枠", { x: 3.45, y: 1.05, w: 9.41, h: 5.49 }, 12],
  ["2 列の片側", { x: 6.9, y: 1.7, w: 5.85, h: 5.0 }, 9.5],
  ["本文の下（横長）", { x: 0.6, y: 4.2, w: 12.1, h: 2.5 }, 7],
];
const CHARTS: [string, DiagramSpec][] = [
  ["棒 4 項目", xy(4)],
  ["棒＋折れ線・題と軸名つき", xy(4, { series: 2, title: "四半期売上の推移（百万円）", ylabel: "売上（百万円）" })],
  ["12 か月", xy(12, { series: 2 })],
  ["5 系列の凡例", xy(6, { series: 5 })],
  ["レーダー 6 軸", radar(6, 2, "競争力評価")],
  ["レーダー 5 系列", radar(8, 5)],
];

describe("#918 a chart laid out for its region keeps its text legible", () => {
  for (const [rn, region, floor] of REGIONS) {
    it.each(CHARTS)(`${rn}: %s`, (_n, spec) => {
      const { texts, bounds } = draw(spec, region);
      expect(minPt(texts)).toBeGreaterThanOrEqual(floor - 0.01);
      for (const b of bounds) expect(inside(b, region), JSON.stringify(b)).toBe(true);
      for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
        expect(hit(texts[i].ink, texts[j].ink), `${texts[i].text} × ${texts[j].text}`).toBe(false);
      }
    });
  }

  it("many long category names in a narrow column: shrunk only as far as they need, never below the old fit", () => {
    const spec = xy(12, { label: (i) => `2026年度${i + 1}月期` });
    const region = REGIONS[1][1];
    const { texts } = draw(spec, region);
    const old = 8 * ((region.w - 0.24) / 13.033); // the full-slide layout, uniformly scaled
    expect(minPt(texts)).toBeGreaterThanOrEqual(old - 0.01);
    const cats = texts.filter((t) => t.text.startsWith("2026"));
    for (let i = 1; i < cats.length; i++) expect(hit(cats[i - 1].ink, cats[i].ink)).toBe(false);
  });

  it("a region larger than the chart enlarges the text by TEXT_SCALE and no further", () => {
    for (const [, spec] of CHARTS) expect(Math.max(...draw(spec, { x: 0, y: 0, w: 20, h: 12 }).texts.map((t) => t.pt))).toBeLessThanOrEqual(13 * TEXT_SCALE + 1e-9);
  });

  it.each(CHARTS)("the native chart frame encloses the same drawing: %s", (_n, spec) => {
    for (const [, region] of REGIONS) {
      const r = nativeChartRect(spec, region)!;
      const { bounds } = draw(spec, region);
      expect(inside(r, region)).toBe(true);
      const grown = { x: r.x - 0.2, y: r.y - 0.2, w: r.w + 0.4, h: r.h + 0.4 };
      for (const b of bounds) expect(inside(b, grown)).toBe(true);
    }
  });
});

describe("#918 deck-03's charts on every bundled template, preview and PPTX alike", () => {
  const ROOT = resolve(__dirname, "..");
  const DIR = resolve(ROOT, "public/templates/slide");
  const deck = parseMd(readFileSync(resolve(ROOT, "samples/deck-03-report-charts.md"), "utf8"));
  const PIN = "Content.1Body.Single";
  it.each(readdirSync(DIR).filter((f) => f.endsWith(".pptx")))("%s", async (file) => {
    const tpl = await loadTemplate(readFileSync(resolve(DIR, file)));
    const layout = findLayout(tpl, PIN)!;
    for (const i of [2, 3]) {
      const slide = { ...deck.slides[i], layout: PIN };
      const [fig] = planSlideFigures(slide, layout.placeholders).diagrams;
      const spec = DiagramSpecSchema.parse(loadYaml(fig.yaml));
      expect(["xychart", "radar"]).toContain(spec.type);
      expect(minPt(draw(spec, fig.region).texts)).toBeGreaterThanOrEqual(9);
      const svg = renderDiagramToSvg(spec, overlaySvgOptions(spec, fig.region, undefined, spec, figureBackdrop(tpl, layout, fig.frame)));
      const html = renderToStaticMarkup(
        <SlideCard slide={slide} slideIndex={0} totalSlides={1} layout={layout} masterBgColor={tpl.masterBgColor}
          masterDecorations={tpl.masterDecorations} masterStaticTexts={tpl.masterStaticTexts} scale={96} exportMode />);
      expect(html).toContain(svg.slice(svg.indexOf(">") + 1, svg.lastIndexOf("</svg>")));
    }
  });
});
