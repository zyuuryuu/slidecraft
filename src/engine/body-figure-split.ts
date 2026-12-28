/**
 * body-figure-split.ts — 文と図・グラフ・表・画像を左右に並べたスライドで、主役の図に広い幅を割り当てる。
 *
 * 2 列のレイアウトは等幅なので、短い箇条書きの横に図を置くと、文の側は半分以上が空き、図は列の幅まで縮む。
 * 文が少ない幅でも読める分だけ文の列を狭め、その分を図の列に渡す。
 *
 *  - レイアウトの選択・束縛・Markdown は変えない（body-auto-stack と同じ）。選ばれた 2 列の枠の x と幅だけを、この
 *    スライドで置き直す。どちらが左かも原稿のまま。
 *  - 対象: 左右の余白を 0 にした同梱テンプレ（template-finish の flushText）で、列に専用の面（カード）が無いもの。
 *    社外のテンプレと、以前の版で作った資料は変わらない。
 *  - 図の縦横比が分かるときは、枠の高さいっぱいに描ける幅までしか広げない（縦長の図に余分な幅を渡さない）。ただし、
 *    その幅では文字が小さい流れ図には、並べ直して大きくできるように幅を全部渡す。
 *
 * arrangedLayout から呼ばれ、プレビュー・書き出し・診断が同じ layout を読む（R8）。純粋（R2）。
 */
import type { FigureBlock, SlideIR } from "./slide-schema";
import type { DecoRect, LayoutInfo, PlaceholderInfo } from "./template-loader";
import { placedFigures } from "./figure-placement";
import { bodyPlaceholders } from "./visual-placement";
import { isGroupedSlide, slideMarker } from "./slide-markers";
import { SELF_ARRANGING, diagramExtent, nativeDiagramSpec } from "./figure-draw-region";
import { GOOD_NAME_PT, runsDown } from "./figure-arrange";
import { paintedExtent } from "./figure-painted-extent";
import { nodeTextPt } from "./figure-text";
import type { Box } from "./draw-target";
import { bodyTextHeightPt, hasWidow } from "./text-fit";
import { INSET_IN } from "./title-fit";
import { withShapeXfrm } from "./ooxml-geom";

/** 文の列の幅（2 列とすき間を除いた幅に対する割合）。狭いほうから試し、最後の 1〜2 文字だけが次の行に落ちない、読める最初の幅を採る。 */
const TEXT_SHARES = [0.34, 0.38, 0.42, 0.46];
const GAP_IN = 0.6;
/** 文がこの割合の高さに収まり、1 段落あたりの行数が平均で MAX_LINES 以下なら「読める幅」。 */
const FILL = 0.7;
const MAX_LINES = 2;
const EMU_PER_IN = 914400;

/** template-finish の flushText を通った枠か（同梱テンプレの印）。 */
export const isFlush = (p: PlaceholderInfo) => p.flush === true;

/** 列ごとに面が敷かれているか（面は動かせないので、枠だけを動かすと外れる）。 */
export function hasColumnPanels(decos: readonly DecoRect[], a: PlaceholderInfo["style"], b: PlaceholderInfo["style"]): boolean {
  const covers = (d: DecoRect, s: PlaceholderInfo["style"]) => {
    const w = Math.min(d.x + d.w, s.x + s.w) - Math.max(d.x, s.x), h = Math.min(d.y + d.h, s.y + s.h) - Math.max(d.y, s.y);
    return w > 0 && h > 0 && w * h > 0.5 * s.w * s.h;
  };
  return decos.some((d) => covers(d, a) !== covers(d, b));
}

/** 図の縦横比。枠に合わせて組み直す図（グラフ・日程表・年表）は、どんな枠にも合うので undefined。 */
function drawnAspect(f: FigureBlock, aspectOf: (f: FigureBlock) => number | undefined): number | undefined {
  const spec = nativeDiagramSpec(f);
  if (!spec) return aspectOf(f);
  const b = SELF_ARRANGING.has(spec.type) ? undefined : diagramExtent(spec);
  return b && b.maxY > b.minY ? (b.maxX - b.minX) / (b.maxY - b.minY) : undefined;
}

/** 高さで決まる縦の流れ図の文字が、その枠では小さいか。小さい図は横に広い箱に並べ直せる（figure-arrange）ので、幅をもらう。 */
function isSmallIn(f: FigureBlock, box: Box & { fontSize: number }): boolean {
  const spec = nativeDiagramSpec(f);
  if (!spec || !runsDown(spec)) return false;
  const region = { x: box.x, y: box.y, w: box.w, h: box.h, textPt: nodeTextPt(box.fontSize) };
  return (paintedExtent(spec, { omitTitle: true, useHeaderBar: false, region })?.maxFontPt ?? Infinity) < GOOD_NAME_PT;
}

interface Split { idx: Map<string, { x: number; w: number }> }

function plan(slide: SlideIR, layout: Pick<LayoutInfo, "placeholders" | "decorations">, aspectOf: (f: FigureBlock) => number | undefined): Split | undefined {
  if (slide.arrange || isGroupedSlide(slide) || slideMarker(slide)) return undefined;
  const body = slide.placeholders.filter((p) => /^[1-9]$/.test(p.idx));
  const placed = placedFigures(slide);
  if (body.length !== 1 || placed.length !== 1 || placed[0].figure.kind === "code") return undefined;
  const phs = bodyPlaceholders(layout.placeholders);
  if (phs.length !== 2 || !phs.every(isFlush)) return undefined;
  const at = Number(placed[0].ordinal) - 1; // 図の入る枠（0 か 1）
  if (!(at === 0 || at === 1) || Number(body[0].idx) - 1 === at) return undefined;
  const figure = phs[at].style, text = phs[1 - at].style;
  const [l, r] = figure.x < text.x ? [figure, text] : [text, figure];
  if (l.x + l.w > r.x + 0.01 || Math.abs(l.y - r.y) > 0.01 || hasColumnPanels(layout.decorations, l, r)) return undefined;

  const usable = r.x + r.w - l.x - GAP_IN;
  const aspect = drawnAspect(placed[0].figure, aspectOf);
  const wanted = aspect && !isSmallIn(placed[0].figure, { ...figure, w: Math.max(figure.w, aspect * figure.h) }) ? aspect * figure.h : Infinity;
  if (figure.w >= wanted) return undefined; // 高さで決まる図は、広げても大きくならない
  const paragraphs = body[0].paragraphs;
  const oneLine = bodyTextHeightPt(paragraphs, { ...text, w: 1000 });
  const heightAt = (s: number) => bodyTextHeightPt(paragraphs, { ...text, w: usable * s });
  const readable = TEXT_SHARES.filter((s) => heightAt(s) <= text.h * 72 * FILL && heightAt(s) <= oneLine * MAX_LINES);
  // 見積もりは左右の余白を引いて折り返す。この枠の余白は 0（flush）なので、その分を足す
  const share = readable.find((s) => !hasWidow(paragraphs, { ...text, w: usable * s + 2 * INSET_IN })) ?? readable[0];
  if (share === undefined) return undefined;
  const figureW = Math.min(usable * (1 - share), wanted);
  if (figureW <= figure.w + 0.1) return undefined;
  const textW = usable - figureW;
  const [lw, rw] = figure.x < text.x ? [figureW, textW] : [textW, figureW];
  return { idx: new Map([[phs.find((p) => p.style === l)!.idx, { x: l.x, w: lw }], [phs.find((p) => p.style === r)!.idx, { x: r.x + r.w - rw, w: rw }]]) };
}

/** 図の列を広げた layout。対象外なら同じ object（byte-identical）。 */
export function figureSplitLayout<L extends Pick<LayoutInfo, "placeholders">>(slide: SlideIR, layout: L & { decorations?: DecoRect[] }, aspectOf: (f: FigureBlock) => number | undefined): L {
  const p = plan(slide, { placeholders: layout.placeholders, decorations: layout.decorations ?? [] }, aspectOf);
  if (!p) return layout;
  const emu = (v: number) => Math.round(v * EMU_PER_IN);
  return {
    ...layout,
    placeholders: layout.placeholders.map((ph) => {
      const to = p.idx.get(ph.idx);
      if (!to) return ph;
      const box = { x: to.x, y: ph.style.y, w: to.w, h: ph.style.h };
      return { ...ph, resolvedRole: "body" as const, style: { ...ph.style, ...box }, shapeXml: withShapeXfrm(ph.shapeXml, { x: emu(box.x), y: emu(box.y), cx: emu(box.w), cy: emu(box.h) }) };
    }),
  };
}
