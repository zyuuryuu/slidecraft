/**
 * placement-quality.ts — 本文と図を置いた layout の「読みやすさ」を測る、ただ 1 つの物差し。純粋（R2）。
 *
 * 図の種類（グラフ・表・流れ図・画像）ごとに別の条件で横・下を選んでいたので、同じページでも種類で置き方の良し悪しが
 * ばらついた。ここで全部を同じ尺度（0〜1）にそろえ、body-place が候補どうしを比べる。
 *
 *  - textFits: 本文が枠に入るか。図を残すために文をあふれさせる置き方は選ばない。
 *  - fails: 入らない・消える・読めない部品の数。1 つでもあれば、点の高い候補より後になる。
 *  - quality: いちばん読みにくい部品の点。平均にすると、文だけ大きくて図がつぶれた置き方が勝ってしまう。
 *  - figures: 図の面積の合計（同点のときに大きいほうを選ぶ）。
 *
 * 文字数をたくさん入れられることは点にしない。部品のそれぞれが、読める大きさと行の長さで置けているかだけを見る。
 */
import { barColumns } from "./table-visuals";
import type { FigureBlock, Paragraph, SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import type { Box } from "./draw-target";
import { bodyTextFit, type FitStyle } from "./text-fit";
import { figureDrawRegion, isChartSpec, nativeDiagramSpec } from "./figure-draw-region";
import { smallestText } from "./layout-block-figure-text";
import { paintedExtent } from "./figure-painted-extent";
import { figureRegions, bodyPlaceholders, resolvedImageAspect, type FigureRegion } from "./visual-placement";
import { tableReadability } from "./table-fit";

export interface PlacementQuality { textFits: boolean; fails: number; quality: number; figures: number }

/** 1 行の字数（全角）: これより狭いと文が細切れになり、これより広いと次の行を目で追いにくい（JLReq はおよそ 40 字まで）。 */
const NARROW_EM = 11;
const GOOD_EM = 16;
const WIDE_EM = 45;
/** 流れ図などの文字: これ未満は読めない / これ以上なら十分。 */
const MIN_FIGURE_PT = 8;
const GOOD_FIGURE_PT = 12;
/** 表の文字が、これ以上なら十分。 */
const GOOD_TABLE_PT = 13;
/** グラフの軸の文字: これ以上なら十分。下回るほど点を下げ、ほかの置き方を試させる。 */
const MIN_CHART_PT = 8;
const GOOD_CHART_PT = 10;
/** グラフの枠（インチ）: 軸の文字と凡例を除いて絵が残る下限と、十分な大きさ。 */
const MIN_CHART = { w: 2.6, h: 1.5 };
const GOOD_CHART = { w: 4.4, h: 3 };
/** これより縦長の枠では、棒の間や軸の文字が詰まる（幅÷高さ）。 */
const UPRIGHT = 0.9;
const GOOD_IMAGE_IN2 = 7;
const INSET_IN = 0.2;

const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ramp = (v: number, from: number, to: number, low: number) => low + (1 - low) * clamp((v - from) / (to - from));

/** 本文の点。入らなければ undefined。 */
export function textQuality(paragraphs: readonly Paragraph[], style: FitStyle): number | undefined {
  const { lines, maxLines } = bodyTextFit(paragraphs, style);
  if (lines > maxLines) return undefined;
  const em = ((style.w - INSET_IN) * 72) / style.fontSize;
  const wraps = bodyTextFit(paragraphs, { ...style, w: 1000 }).lines < lines - 0.01;
  if (!wraps) return 1;
  if (em < GOOD_EM) return ramp(em, NARROW_EM, GOOD_EM, 0.45);
  return em > WIDE_EM ? 0.8 : 1;
}

const area = (b: Box) => b.w * b.h;

/** 図 1 つの点。置けない・読めないときは undefined。 */
function figureQuality(r: FigureRegion): number | undefined {
  const box = r.ph?.style;
  if (!box || !(box.w > 0 && box.h > 0)) return undefined;
  const f: FigureBlock = r.figure;
  if (f.kind === "table") {
    const bars = barColumns(f);
    return remembered(`${box.w.toFixed(3)}|${box.h.toFixed(3)}|${box.fontSize}|${bars}|${JSON.stringify(f.rows)}`, () => {
      const t = tableReadability(f.rows, { ...box, bars });
      return t.over || t.broken ? undefined : (t.tight ? 0.7 : 1) * ramp(t.fontPt, 9, GOOD_TABLE_PT, 0.6);
    });
  }
  if (f.kind === "image") {
    const ar = resolvedImageAspect(f) ?? box.w / box.h;
    const w = Math.min(box.w, box.h * ar);
    return w < 1 ? undefined : clamp(Math.sqrt((w * (w / ar)) / GOOD_IMAGE_IN2));
  }
  const source = f.kind === "diagram" ? f.yaml : f.kind === "mermaid" ? f.mermaid : "";
  return remembered(`${box.w.toFixed(2)}|${box.h.toFixed(2)}|${box.fontSize}|${r.solo}|${!!r.title}|${source}`, () => drawnQuality(r, box));
}

/** 描いて測った点の控え。候補どうし、プレビューと書き出しが、同じ図を同じ枠で何度も測る。 */
const MEMORY = 400;
const memory = new Map<string, number | undefined>();
function remembered(key: string, measure: () => number | undefined): number | undefined {
  if (!memory.has(key)) {
    if (memory.size >= MEMORY) memory.delete(memory.keys().next().value!);
    memory.set(key, measure());
  }
  return memory.get(key);
}

/** グラフ・流れ図など、描いてみないと文字の大きさが分からない図の点。 */
function drawnQuality(r: FigureRegion, box: Box): number | undefined {
  const spec = nativeDiagramSpec(r.figure);
  if (!spec || isChartSpec(spec)) {
    if (box.w < MIN_CHART.w || box.h < MIN_CHART.h) return undefined;
    const region = spec && figureDrawRegion(r);
    const pt = region ? smallestText(spec, region) : GOOD_CHART_PT;
    return Math.min(ramp(pt, MIN_CHART_PT, GOOD_CHART_PT, 0.4), ramp(box.w, MIN_CHART.w, GOOD_CHART.w, 0.5), ramp(box.h, MIN_CHART.h, GOOD_CHART.h, 0.5), ramp(box.w / box.h, 0.4, UPRIGHT, 0.3));
  }
  const region = figureDrawRegion(r);
  const pt = region && paintedExtent(spec, { omitTitle: true, useHeaderBar: false, region })?.minFontPt;
  return pt === undefined || pt < MIN_FIGURE_PT ? undefined : ramp(pt, MIN_FIGURE_PT, GOOD_FIGURE_PT, 0.4);
}

/** `slide` を `layout` に置いたときの読みやすさ。`text` は 1 つ目の本文枠に入る文（無ければ図だけのページ）。 */
export function placementQuality(slide: SlideIR, layout: Pick<LayoutInfo, "placeholders">, text: readonly Paragraph[] | undefined): PlacementQuality {
  const regions = figureRegions(slide, layout.placeholders);
  const first: PlaceholderInfo | undefined = bodyPlaceholders(layout.placeholders)[0];
  const ofText = text && first ? textQuality(text, first.style) : undefined;
  const marks = [...(text ? [ofText] : []), ...regions.map(figureQuality)];
  const read = marks.filter((m): m is number => m !== undefined);
  return {
    textFits: !text || ofText !== undefined,
    fails: marks.length - read.length,
    quality: read.length > 0 ? Math.min(...read) : 0,
    figures: regions.reduce((s, r) => s + (r.ph ? area(r.ph.style) : 0), 0),
  };
}
