/**
 * takeaway-columns.ts — #1266: 列が 2 つ以上あるスライドの `Takeaway:` を、列の上に渡した 1 本の行として置く。純粋（R2）。
 *
 * 専用の枠も、空いた副題の枠も無いとき、結論の行は 1 つ目の列の本文の先頭に入り、その列だけの結論に見えていた。
 *  1. 面（カード）の無い列: 列の上端に置き、その高さだけ列を下げる。見出しなどの上の枠は動かすだけで、いちばん下の枠が縮む。
 *  2. 中身に合わせて伸びる面（panel-fit）の列: 面はテンプレートの図形なので動かせない。伸びたあとの面の下に置く。
 *  3. ほか: 面と、その上にあるもの（題名・副題・罫線）との間が広ければそこ、狭ければ内容の下。
 * どこにも入らなければ undefined（1 つ目の本文の先頭に入るか、置き場が無いと deck-diagnostics が知らせる）。
 */
import type { ImageRect, Paragraph, SlideIR } from "./slide-schema";
import type { DecoRect, LayoutInfo, PlaceholderInfo } from "./template-loader";
import { fieldSlotOf } from "./field-rows";
import { slideBindingPlan } from "./group-binding";
import { isBlankParagraphs } from "./placeholder-binding";
import { placeholderRole, slideIdxRole } from "./template-catalog";
import { figureRegions, SLIDE_IN } from "./visual-placement";
import { placeAt } from "./body-split";
import { fitPanels } from "./panel-fit";
import { fitHeads } from "./panel-heads";
import { measureLines } from "./title-fit";

type Layout = Pick<LayoutInfo, "placeholders"> & Partial<Pick<LayoutInfo, "decorations" | "images" | "staticTexts" | "subtitleBand">>;
export interface ColumnsLine { rect: ImageRect; fontPt: number; placeholders: PlaceholderInfo[]; ink: string | undefined; /** 伸びる面の下 */ underPanels?: boolean }

const LINE_HEIGHT = 1.2;
const INSET_IN = 0.1; // 文字の枠の内側の余白。列の文字と左端をそろえる（flush の枠には余白が無い）
const [MIN_PT, MAX_PT] = [14, 24];
const GAP_IN = 0.2; // 結論の行 ↔ 列
const MAX_SHARE = 0.4; // 縮める枠の高さのこの割合まで
const LINE_PTS = [18, 16, 14]; // 内容の上の空き、または下に置くときの大きさ
const [ROOMY_IN, MARGIN_IN] = [0.12, 0.05]; // 内容の上の空きに置くときの上下の空き（ゆったり・ほかに場所が無いとき）
const ABOVE_SHARE = 0.65; // 内容の上の空きの余りのうち、行の上に取る分（副題より、内容に近づける）
const [BELOW_IN, MIN_BELOW_IN] = [0.2, 0.1]; // 内容の下に置くときの間（ふつう・少なくとも）
const LOWEST_IN = SLIDE_IN.h * 0.92; // ページ番号などの枠が無いテンプレートで、内容を置く下端

const bottomOf = (b: { y: number; h: number }) => b.y + b.h;
const sameColumn = (a: ImageRect, b: ImageRect) => a.x < b.x + b.w && b.x < a.x + a.w;
const overlaps = (a: ImageRect, b: ImageRect) => sameColumn(a, b) && a.y < bottomOf(b) && b.y < bottomOf(a);
/** ページそのもの、または幅いっぱいの帯。文字の後ろにある。 */
const isBackdrop = (d: DecoRect) => d.w >= SLIDE_IN.w * 0.95 && d.h >= SLIDE_IN.h * 0.5;

export function lineOverColumns(slide: SlideIR, layout: Layout, paragraphs: readonly Paragraph[]): ColumnsLine | undefined {
  const phs = layout.placeholders;
  const bound = new Map(slideBindingPlan(slide, layout as LayoutInfo).assignments.map((a) => [a.placeholder.idx, a.content.content] as const));
  const regions = figureRegions(slide, phs);
  const isMeta = (c: SlideIR["placeholders"][number]) => slide.placeholders.includes(c) && !["body", "other"].includes(slideIdxRole(c.idx, false));
  const filled = phs.filter((p) => { const c = bound.get(p.idx); return !!c && !isMeta(c) && !isBlankParagraphs(c.paragraphs); });
  const boxes = [...new Set([...filled, ...regions.flatMap((r) => (r.ph ? [r.ph] : []))])];
  if (boxes.length < 2) return undefined;

  const inset = boxes.some((b) => b.flush) ? 0 : INSET_IN;
  const x = Math.min(...boxes.map((b) => b.style.x)) + inset;
  const y = Math.min(...boxes.map((b) => b.style.y));
  const w = Math.max(...boxes.map((b) => b.style.x + b.style.w)) - inset - x;
  const heightAt = (pt: number, width = w) => measureLines([...paragraphs], { w: width, h: 0 }, pt).lines * (pt / 72) * LINE_HEIGHT;
  const others: ImageRect[] = [
    ...phs.filter((p) => bound.has(p.idx) && !boxes.includes(p)).map((p) => p.style),
    ...(layout.images ?? []), ...(layout.staticTexts ?? []).map((t) => t.style),
    ...(layout.subtitleBand && "rect" in layout.subtitleBand ? [layout.subtitleBand.rect] : []),
  ];
  const decorations = (layout.decorations ?? []).filter((d) => !isBackdrop(d));
  const behind = decorations.filter((d) => boxes.some((b) => overlaps(d, b.style)));
  const growing = behind.some((d) => d.panelXml);
  const fixed = regions.flatMap((r) => (r.figure.kind === "image" && r.figure.rect ? [r.figure.rect] : []));

  const lowest = boxes.filter((b) => !boxes.some((o) => o !== b && sameColumn(o.style, b.style) && o.style.y > b.style.y));
  // 面の外の地で読める色: 伸びる面は地に近い色なので（SlideCraft のテンプレート）、その上の文字の色。ほかは、図形の上に無い題名か副題の色。
  const onShape = (p: PlaceholderInfo) => (layout.decorations ?? []).some((d) => !d.hollow && !isBackdrop(d) && d.h > MARGIN_IN && overlaps(d, p.style));
  const pageInk = growing ? lowest[0].style.fontColor : phs.find((p) => ["title", "subtitle"].includes(placeholderRole(p)) && !onShape(p))?.style.fontColor;
  const left = Math.min(x, ...behind.map((d) => d.x + inset));
  const area = { x: left, y: 0, w: Math.max(x + w, ...behind.map((d) => d.x + d.w - inset)) - left, h: SLIDE_IN.h };
  const onPage = [...others, ...decorations, ...fixed].filter((b) => sameColumn(b, area));

  /** 内容と、その上にあるものとの間。 */
  const above = (margin: number): ColumnsLine | undefined => {
    const limit = Math.min(y, ...behind.map((d) => d.y), ...fixed.map((b) => b.y));
    const over = onPage.filter((b) => b.y < limit - 0.01);
    if (over.length === 0) return undefined;
    const top = Math.max(...over.map(bottomOf));
    const fontPt = LINE_PTS.find((pt) => heightAt(pt, area.w) + 2 * margin <= limit - top);
    if (!fontPt) return undefined;
    const h = heightAt(fontPt, area.w);
    return { rect: { x: area.x, y: top + (limit - top - h) * ABOVE_SHARE, w: area.w, h }, fontPt, placeholders: phs, ink: pageInk };
  };
  /** 内容の下。出典の行もそこに置かれる（field-rescue）ので、出典のあるスライドでは使わない。 */
  const below = (): ColumnsLine | undefined => {
    if (slide.placeholders.some((c) => c.idx === "source" && !isBlankParagraphs(c.paragraphs)) && !phs.some((p) => fieldSlotOf(p) === "source")) return undefined;
    const fitted = growing ? fitPanels(slide, fitHeads(slide, layout as LayoutInfo)) : undefined;
    const ends = fitted
      ? [...(fitted.slidePanels ?? []), ...behind].map(bottomOf)
      : [...boxes.map((b) => bottomOf(b.style)), ...behind.map(bottomOf), ...fixed.map(bottomOf)];
    const end = Math.max(...ends);
    const footers = phs.filter((p) => !boxes.includes(p) && p.style.h > 0 && p.style.y >= Math.max(end, LOWEST_IN)).map((p) => p.style.y);
    const floor = Math.min(...(footers.length ? footers : [LOWEST_IN]), ...onPage.filter((b) => b.y >= end - 0.01).map((b) => b.y));
    const fontPt = LINE_PTS.find((pt) => end + MIN_BELOW_IN + heightAt(pt, area.w) <= floor);
    if (!fontPt) return undefined;
    const h = heightAt(fontPt, area.w);
    return { rect: { x: area.x, y: Math.min(end + BELOW_IN, floor - h), w: area.w, h }, fontPt, placeholders: phs, ink: pageInk, ...(growing ? { underPanels: true } : {}) };
  };
  const elsewhere = () => (growing ? undefined : above(ROOMY_IN)) ?? below() ?? above(MARGIN_IN);
  if (behind.length > 0) return elsewhere();

  // 本文の大きさ（同じ高さに並ぶ見出しではなく、いちばん下の枠のもの）
  const fontPt = Math.min(MAX_PT, Math.max(MIN_PT, Math.min(...lowest.map((b) => b.style.fontSize || MAX_PT))));
  const rect = { x, y, w, h: heightAt(fontPt) };
  const down = rect.h + GAP_IN;
  // 行の下に来る枠だけを動かす。離れた下の段の枠まで動かすと、その下の出典などに当たる。
  const moved = new Set<PlaceholderInfo>(boxes.filter((b) => b.style.y < y + down));
  for (const b of [...boxes].sort((p, q) => p.style.y - q.style.y)) {
    if (!lowest.includes(b) && moved.has(b)) for (const o of boxes) if (sameColumn(o.style, b.style) && o.style.y > b.style.y && o.style.y < bottomOf(b.style) + down) moved.add(o);
  }
  /** 下げたあとの枠。すぐ下に動かない枠があればその上まで、無ければ内容の下端までに収める。 */
  const floorOf = (b: PlaceholderInfo) => Math.min(Math.max(...boxes.map((o) => bottomOf(o.style))), ...boxes.filter((o) => !moved.has(o) && sameColumn(o.style, b.style) && o.style.y > b.style.y).map((o) => o.style.y));
  const isLast = (b: PlaceholderInfo) => ![...moved].some((o) => o !== b && sameColumn(o.style, b.style) && o.style.y > b.style.y);
  const lowered = new Map([...moved].map((b) => [b, isLast(b) ? Math.min(b.style.h, floorOf(b) - b.style.y - down) : b.style.h] as const));
  if ([...others, ...fixed].some((b) => overlaps(b, rect)) || [...lowered].some(([b, h]) => h < b.style.h * (1 - MAX_SHARE))) return elsewhere();
  const placeholders = phs.map((p) => (lowered.has(p) ? placeAt(p, { x: p.style.x, y: p.style.y + down, w: p.style.w, h: lowered.get(p)! }) : p));
  return { rect, fontPt, placeholders, ink: lowest.find((b) => !fieldSlotOf(b))?.style.fontColor };
}
