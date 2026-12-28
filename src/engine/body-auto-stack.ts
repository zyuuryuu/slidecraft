/**
 * body-auto-stack.ts — #1074: 短い本文の横に置くと文字が読めないほど小さくなる横長の図を、本文の下に置く。
 *
 * 本文＋図は 2 列のレイアウトに入り、左から右へ並ぶ図は列の幅まで縮む（箱 3 つでも約 6pt）。そのとき列の上下は
 * 空いている。そこで、2 列を合わせた面の上に本文、下に図を置く。
 *
 *  - 2 列のまま置き直せるレイアウト（stack-area）は、選択を変えない。2 つの枠の位置だけを、このスライドで置き直す。
 *  - 列ごとにカードなどの飾りがあるレイアウトは、合わせると飾りをまたぐ。レイアウトを選ぶ所（autoSelectLayout）が
 *    oneBodyForStack に聞いて、本文 1 枠のレイアウトに替える。1 枚だけの読み出しはその名前に固定されるので、
 *    本文 1 枠のレイアウトに載った「本文＋図 1 つ」は、いつもここで上下に置く（置かないと図の枠が無い）。
 *  - 条件: 下に置いても図の文字が小さくならず（EASY_PT 以上あれば少し小さくてもよい）、文字か図の大きさ（縦横の平均）が GAIN 倍以上になる。横では向きを変えないと
 *    読めない図（figure-arrange）は、書いた向きのまま下に置けるなら下に置く。
 *  - `<!-- arrange -->` を書いたスライドは、その指定（body-arrange-layout）に従う。
 *
 * arrangedLayout から呼ばれ、プレビュー・書き出し・診断が同じ layout を読む（R8）。純粋（R2）。
 */
import { insetHeightIn } from "./text-insets";
import type { SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import { pickLayout, type CatalogEntry, type LayoutCatalog } from "./template-catalog";
import { sideBySide, stackArea, type StackArea } from "./stack-area";
import { placeAt, splitBody } from "./body-split";
import { placedFigures } from "./figure-placement";
import { bodyPlaceholders } from "./visual-placement";
import { cappedDiagramRegion, figureDrawRegion, isChartSpec, nativeDiagramSpec } from "./figure-draw-region";
import { paintedExtent, type PaintedExtent } from "./figure-painted-extent";
import type { Box, FigureBox } from "./draw-target";
import { nodeTextPt } from "./figure-text";
import { slideFieldKinds } from "./field-rows";
import { isGroupedSlide, slideMarker } from "./slide-markers";
import { bodyTextHeightPt } from "./text-fit";
import { MAX_SPREAD, spreadStyle } from "./body-balance";
import { baseLineFactor } from "./list-indent";

const GAIN = 1.3;
/** この大きさがあれば、横に置いたときより文字が少し小さくても、図が大きく見えるほうを選ぶ。 */
const EASY_PT = 14;
const EPS = 1e-6;
const MIN_GAP_IN = 0.2;
/** 余った高さの分け方: 本文と図の間（上限つき。離れすぎると別の話に見える）。本文はほかのページと同じ高さから始め、残りは図の下に置く。 */
const GAP_SHARE = 0.35;
const MAX_GAP_IN = 0.9;

interface Stacked { text: Box; figure: Box; spread: number; paintedH: number }

/** 枠の形に合わせて自分で並ぶ図。もとの縦横比で枠を切らず、空いた所を全部渡す。 */
const FILLS_BOX: ReadonlySet<string> = new Set(["gantt", "journey", "timeline", "quadrant"]);

/** 本文 1 つ＋図 1 つのスライドの、本文と図。グラフ、並べ方の指定やグループのあるスライドは対象外。 */
function textAndFigure(slide: SlideIR) {
  if (slide.arrange || isGroupedSlide(slide) || slideMarker(slide)) return undefined;
  const body = slide.placeholders.filter((p) => /^[1-9]$/.test(p.idx));
  const placed = placedFigures(slide);
  if (body.length !== 1 || body[0].idx !== "1" || placed.length !== 1 || placed[0].ordinal !== "2") return undefined;
  const spec = nativeDiagramSpec(placed[0].figure);
  return spec && !isChartSpec(spec) ? { paragraphs: body[0].paragraphs, spec, placed: placed[0] } : undefined;
}

/** 図の大きさを変えずに入るだけ、項目の間もほかのページと同じ規則（body-balance）で広げる。 */
function plan(slide: SlideIR, area: StackArea, beside: Box | undefined): Stacked | undefined {
  const base = planAt(slide, area, beside, 1);
  if (!base || baseLineFactor(area.style.levelSpacing) <= 1) return base;
  const same = (s: Stacked | undefined) => s && Math.abs(s.figure.w - base.figure.w) < EPS && Math.abs(s.paintedH - base.paintedH) < EPS;
  for (const spread of [MAX_SPREAD, (1 + MAX_SPREAD) / 2]) {
    const wider = planAt(slide, area, beside, spread);
    if (same(wider)) return wider;
  }
  return base;
}

/** `area` の上に本文、下に図を置いた 2 つの枠。`beside` は横に置くときの図の枠（無ければ比べずに置く）。 */
function planAt(slide: SlideIR, area: StackArea, beside: Box | undefined, spread: number): Stacked | undefined {
  const s = textAndFigure(slide);
  if (!s) return undefined;
  const { box, style } = area;
  const textH = bodyTextHeightPt(s.paragraphs, { ...spreadStyle(style, spread), w: box.w }) / 72 + insetHeightIn(style);
  const room = { ...box, y: box.y + textH + MIN_GAP_IN, h: box.h - textH - MIN_GAP_IN };
  if (room.h <= 0) return undefined;
  const below = FILLS_BOX.has(s.spec.type) ? { region: { ...room, textPt: nodeTextPt(style.fontSize) } as FigureBox, paintedH: room.h } : cappedDiagramRegion(s.spec, room, style.fontSize);
  if (!below) return undefined;
  if (beside) {
    // 図は枠に合わせて組み直され、文字も読める大きさまで上げられる（figure-arrange・figure-text）。縮尺の計算ではなく、
    // 実際に描いた文字と図の大きさで比べる。
    const besideAt = figureDrawRegion({ ...s.placed, ph: { idx: "2", name: "", type: "body", shapeXml: "", style: { ...style, ...beside } } });
    const [now, then] = [besideAt, below.region].map((region) => paintedExtent(s.spec, { omitTitle: true, useHeaderBar: false, region }));
    const turned = (at: FigureBox | undefined) => (at?.arranged?.direction ?? s.spec.direction) !== s.spec.direction;
    if (!now || !then || turned(below.region)) return undefined;
    if (then.minFontPt < Math.min(now.minFontPt, EASY_PT) - EPS) return undefined;
    const size = (e: PaintedExtent) => Math.sqrt((e.maxX - e.minX) * (e.maxY - e.minY));
    if (!turned(besideAt) && then.minFontPt < now.minFontPt * GAIN && size(then) < size(now) * GAIN) return undefined;
  }
  const free = room.h - below.paintedH;
  const gap = Math.min(MAX_GAP_IN, free * GAP_SHARE);
  return {
    spread, paintedH: below.paintedH,
    text: { x: box.x, y: box.y, w: box.w, h: textH + MIN_GAP_IN / 2 + gap / 2 }, // 図との間の半分まで＝見積もりより少し折り返しが増えても枠に入る
    figure: { ...below.region, y: below.region.y - free / 2 + gap },
  };
}

/** 図を本文の下に置いた layout。対象外なら同じ object（byte-identical）。 */
export function autoStackedLayout<L extends Pick<LayoutInfo, "placeholders">>(slide: SlideIR, layout: L & Partial<Pick<LayoutInfo, "decorations" | "images" | "staticTexts">>): L {
  const bodies = bodyPlaceholders(layout.placeholders);
  const area = stackArea(bodies, layout);
  const [first, second] = bodies;
  const p = area && plan(slide, area, second?.style);
  if (!p) return layout;
  const spaced = (ph: PlaceholderInfo) => ({ ...ph, style: spreadStyle(ph.style, p.spread) });
  if (!second) {
    const split = splitBody(layout, first, p.text, p.figure);
    return { ...split, placeholders: split.placeholders.map((ph) => (ph.idx === first.idx ? spaced(ph) : ph)) };
  }
  // resolvedRole: 低い枠が、位置からの推定で帯と読まれないように本文の枠と明示する（#855 と同じ）。
  return { ...layout, placeholders: layout.placeholders.map((ph) => (ph === first ? { ...spaced(placeAt(ph, p.text)), resolvedRole: "body" as const } : ph === second ? { ...placeAt(ph, p.figure), resolvedRole: "body" as const } : ph)) };
}

/** 選ばれた 2 列のレイアウトが、置き直せない（列ごとに飾りがある）うえに図が読めない大きさになるとき、代わりに使う
 *  本文 1 枠のレイアウト。替えないときは undefined。 */
export function oneBodyForStack(slide: SlideIR, chosen: CatalogEntry, catalog: LayoutCatalog): CatalogEntry | undefined {
  if (chosen.bodyCount !== 2 || chosen.stack || !textAndFigure(slide)) return undefined;
  const [l, r] = chosen.bodyBoxes;
  if (!sideBySide(l, r)) return undefined;
  // 同じマスターの中で選び、まとめ・出典の行が入る枠を失わない（#99・#397）。
  const rows = slideFieldKinds(slide).filter((k) => chosen.fieldSlots?.some((f) => f.kind === k));
  const holds = (e: CatalogEntry) => rows.every((k) => e.fieldSlots?.some((f) => f.kind === k && f.bodyOrdinal === undefined));
  const one = pickLayout(catalog.filter((e) => e.bodyCount === 1 && e.stack && e.hasTitle && e.master === chosen.master && holds(e)), "content", 1);
  return one && plan(slide, one.stack!, r) ? one : undefined;
}
