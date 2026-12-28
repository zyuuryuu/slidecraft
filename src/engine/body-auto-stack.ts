/**
 * body-auto-stack.ts — #1074: 短い本文の横に置くと文字が読めないほど小さくなる横長の図を、本文の下に置く。
 *
 * 本文＋図は 2 列のレイアウトに入り、左から右へ並ぶ図は列の幅まで縮む（箱 3 つでも約 6pt）。そのとき列の上下は
 * 空いている。そこで、2 列を合わせた面の上に本文、下に図を置く。
 *
 *  - レイアウトの選択は変えない。選ばれた 2 列レイアウトの 2 つの枠の位置だけを、このスライドで置き直す。
 *    束縛・Markdown・「固定」の扱いは 2 列のまま（1 枚だけ読み出して書き戻しても見た目が変わらない）。
 *  - 対象: 行間を広げた同梱テンプレ（body-balance と同じ印）で、列に専用の面（カード）が敷かれていないレイアウト。
 *    社外テンプレ・配布資料・Executive は変わらない。
 *  - 条件: 横に置くと図の文字が SMALL_PT より小さく、下に置くと GAIN 倍以上になる。どちらかを欠けば横のまま。
 *  - `<!-- arrange -->` を書いたスライドは、その指定（body-arrange-layout）に従う。
 *
 * arrangedLayout から呼ばれ、プレビュー・書き出し・診断が同じ layout を読む（R8）。純粋（R2）。
 */
import type { SlideIR } from "./slide-schema";
import type { DecoRect, LayoutInfo, PlaceholderInfo } from "./template-loader";
import { placedFigures } from "./figure-placement";
import { bodyPlaceholders } from "./visual-placement";
import { cappedDiagramRegion, diagramExtent, isChartSpec, nativeDiagramSpec } from "./figure-draw-region";
import { paintedExtent } from "./figure-painted-extent";
import { fitTransform, type Box } from "./draw-target";
import { isGroupedSlide, slideMarker } from "./slide-markers";
import { baseLineFactor } from "./list-indent";
import { bodyTextHeightPt } from "./text-fit";
import { withShapeXfrm } from "./ooxml-geom";

const SMALL_PT = 9;
const GAIN = 1.3;
const INSET_IN = 0.1; // text-fit の枠の内側の余白
const MIN_GAP_IN = 0.2;
/** 余った高さの分け方: 本文と図の間（上限つき。離れすぎると別の話に見える）と、残りのうち本文の上。 */
const GAP_SHARE = 0.35;
const MAX_GAP_IN = 0.9;
const TOP_SHARE = 0.4;
const EMU_PER_IN = 914400;

const covers = (d: DecoRect, b: Box) => {
  const w = Math.min(d.x + d.w, b.x + b.w) - Math.max(d.x, b.x), h = Math.min(d.y + d.h, b.y + b.h) - Math.max(d.y, b.y);
  return w > 0 && h > 0 && w * h > 0.5 * b.w * b.h;
};

/** 置き直した 2 つの枠。置き直さないときは undefined。 */
function plan(slide: SlideIR, layout: Pick<LayoutInfo, "placeholders" | "decorations">): { text: PlaceholderInfo; figure: PlaceholderInfo; textBox: Box; figureBox: Box } | undefined {
  if (slide.arrange || isGroupedSlide(slide) || slideMarker(slide)) return undefined;
  const body = slide.placeholders.filter((p) => /^[1-9]$/.test(p.idx));
  const placed = placedFigures(slide);
  if (body.length !== 1 || body[0].idx !== "1" || placed.length !== 1 || placed[0].ordinal !== "2") return undefined;
  const phs = bodyPlaceholders(layout.placeholders);
  if (phs.length !== 2 || phs.some((p) => !(baseLineFactor(p.style.levelSpacing) > 1))) return undefined;
  const [l, r] = phs.map((p) => p.style);
  if (l.x + l.w > r.x + 0.01 || r.y >= l.y + l.h || l.y >= r.y + r.h) return undefined; // 左右に並ぶ 2 枠だけ
  if ((layout.decorations ?? []).some((d) => covers(d, l) !== covers(d, r))) return undefined; // 列ごとの面
  const spec = nativeDiagramSpec(placed[0].figure);
  const extent = spec && !isChartSpec(spec) ? diagramExtent(spec) : undefined;
  const maxFontPt = extent && paintedExtent(spec!)?.maxFontPt;
  if (!spec || !extent || !maxFontPt) return undefined;

  const y = Math.min(l.y, r.y);
  const box = { x: l.x, y, w: r.x + r.w - l.x, h: Math.max(l.y + l.h, r.y + r.h) - y };
  const textH = bodyTextHeightPt(body[0].paragraphs, { ...l, w: box.w }) / 72 + 2 * INSET_IN;
  const room = box.h - textH - MIN_GAP_IN;
  if (room <= 0) return undefined;
  const below = cappedDiagramRegion(spec, { ...box, y: box.y + textH + MIN_GAP_IN, h: room }, l.fontSize);
  const beside = fitTransform(extent, r).scale;
  if (!below || beside * maxFontPt >= SMALL_PT || below.scale < beside * GAIN) return undefined;

  const free = room - below.paintedH;
  const gap = Math.min(MAX_GAP_IN, free * GAP_SHARE);
  const top = (free - gap) * TOP_SHARE;
  return {
    text: phs[0], figure: phs[1],
    textBox: { x: box.x, y: box.y + top, w: box.w, h: textH + MIN_GAP_IN / 2 + gap / 2 }, // 図との間の半分まで＝見積もりより少し折り返しが増えても枠に入る
    figureBox: { ...below.region, y: below.region.y - free / 2 + top + gap },
  };
}

/** 図を本文の下に置いた layout。対象外なら同じ object（byte-identical）。 */
export function autoStackedLayout<L extends Pick<LayoutInfo, "placeholders">>(slide: SlideIR, layout: L & { decorations?: DecoRect[] }): L {
  const p = plan(slide, { placeholders: layout.placeholders, decorations: layout.decorations ?? [] });
  if (!p) return layout;
  const emu = (v: number) => Math.round(v * EMU_PER_IN);
  // resolvedRole: 低い枠が、位置からの推定で帯と読まれないように本文の枠と明示する（#855 と同じ）。
  const put = (ph: PlaceholderInfo, b: Box): PlaceholderInfo => ({ ...ph, resolvedRole: "body", style: { ...ph.style, ...b }, shapeXml: withShapeXfrm(ph.shapeXml, { x: emu(b.x), y: emu(b.y), cx: emu(b.w), cy: emu(b.h) }) });
  return { ...layout, placeholders: layout.placeholders.map((ph) => (ph === p.text ? put(ph, p.textBox) : ph === p.figure ? put(ph, p.figureBox) : ph)) };
}
