/**
 * column-widths.ts — 横に並ぶ 2〜3 列の本文の幅を、中身の量に合わせて決める。純粋（R2）。
 *
 * 列のレイアウトは等幅なので、長い箇条書きの横に小さな表を置くと、文は何度も折り返すのに表の側は空く。中身が偏っている
 * ページだけ、列の境目を動かす。
 *
 *  - 幅は 12 等分の格子（段組みで広く使われる決め方）の区切りだけを使う。2 列なら 5:7 と 4:8、3 列なら 3:4:5 と 3:3:6。
 *    ページごとに半端な幅にならない。
 *  - 等幅が基本（幅の差は、読み手には意味があるように見える）。入らない部品が入る・読みにくい部品が読めるようになる・いちばん
 *    長い列が 2 行以上短くなる、のどれかのときだけ動かす。その代わりにほかの列が読みにくくなる幅は選ばない。
 *  - 列ごとにカードや罫線が敷いてあるレイアウト（動かすと外れる）と、もともと幅の違う列は、そのまま。
 *  - 原稿に `<!-- col width=40% -->` と書いた幅は、格子や下限に合わせず、そのまま使う（ADR-0056）。
 *  - 「文 1 つと図 1 つ」は対象外。body-figure-split と body-auto-stack・body-place が、上下に置く案も含めて決める。
 *
 * arrangedLayout から呼ばれ、プレビュー・書き出し・診断が同じ layout を読む（R8）。
 */
import type { Paragraph, SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import { slideFigures } from "./slide-figures";
import { columnOrdinals, placedFigures } from "./figure-placement";
import { isGroupedSlide, slideMarker } from "./slide-markers";
import { bodyPlaceholders, figureRegions, nthBody } from "./visual-placement";
import { slideBindingPlan } from "./group-binding";
import { isBlankParagraphs } from "./placeholder-binding";
import { withColumnFigures } from "./column-figures";
import { sideBySide, stackArea } from "./stack-area";
import { placementQuality, textQuality } from "./placement-quality";
import { bodyTextHeightPt } from "./text-fit";
import { estimateTableRowHeightsIn } from "./table-layout";
import { extraBody, placeAt } from "./body-split";
import { placeholderRole } from "./template-catalog";

const GRID = 12;
/** 等幅のほかに試す分け方（格子の数）。 */
const SPLITS: Record<number, number[][]> = {
  2: [[5, 7], [7, 5], [4, 8], [8, 4]],
  3: [[3, 4, 5], [3, 5, 4], [4, 3, 5], [5, 3, 4], [4, 5, 3], [5, 4, 3], [3, 3, 6], [3, 6, 3], [6, 3, 3]],
};
const EPS = 0.02;
/** これくらいの幅の差は、等幅のつもりで置かれた列とみなす。 */
const ALIKE = 0.12;
/** 列の幅の下限（本文の全角の字数）。見出しや短い語が細切れにならない幅。 */
const MIN_EM = 9;
/** 動かすのは、いちばん長い列がこれだけ短くなるとき（行）。 */
const GAIN_LINES = 1.8;
/** 読みやすさの点（placement-quality）が、これだけ良くなるとき。 */
const GAIN = 0.12;
const LINE_EM = 1.2;

type Columned = Pick<LayoutInfo, "placeholders">;
type Obstacles = Partial<Pick<LayoutInfo, "name" | "decorations" | "images" | "staticTexts">>;
interface Measure { fails: number; quality: number; tall: number }

/** 幅を変えられる列（左から順）。同じ高さに同じ幅で並び、列ごとの飾りが無いときだけ。 */
function movableColumns(layout: Columned & Obstacles): PlaceholderInfo[] | undefined {
  const bodies = bodyPlaceholders(layout.placeholders);
  if (!(bodies.length in SPLITS)) return undefined;
  const [first] = bodies;
  const even = bodies.every((b) => b.style.w > 0 && Math.abs(b.style.w - first.style.w) < ALIKE * first.style.w && Math.abs(b.style.y - first.style.y) < EPS && Math.abs(b.style.h - first.style.h) < EPS);
  return even && bodies.slice(1).every((b, i) => stackArea([bodies[i], b], layout)) ? bodies : undefined;
}

/** 列を `shares`（合計 1）の幅に置いた layout。左端・右端と、列の間は変えない。 */
function withShares<L extends Columned>(layout: L, columns: readonly PlaceholderInfo[], shares: readonly number[]): L {
  const usable = columns.reduce((w, c) => w + c.style.w, 0);
  const moved = new Map<PlaceholderInfo, PlaceholderInfo>();
  let x = columns[0].style.x;
  columns.forEach((c, i) => {
    const w = usable * shares[i];
    moved.set(c, { ...placeAt(c, { x, y: c.style.y, w, h: c.style.h }), resolvedRole: "body" });
    const next = columns[i + 1];
    if (next) x += w + next.style.x - c.style.x - c.style.w;
  });
  return { ...layout, placeholders: layout.placeholders.map((p) => moved.get(p) ?? p) };
}

/** その幅で、いちばん長い列の高さ（pt）と、いちばん読みにくい部品の点。 */
function measure(slide: SlideIR, layout: Columned, idxs: readonly string[], texts: ReadonlyMap<string, readonly Paragraph[]>): Measure {
  const placed = withColumnFigures(slide, layout);
  const regions = figureRegions(slide, placed.placeholders);
  const figures = regions.length > 0 ? placementQuality(slide, placed, undefined) : { fails: 0, quality: 1 };
  let { fails, quality } = figures, tall = 0;
  for (const idx of idxs) {
    const box = placed.placeholders.find((p) => p.idx === idx)!;
    const before = layout.placeholders.find((p) => p.idx === idx)!;
    const text = texts.get(idx);
    let height = 0;
    if (text) {
      const q = textQuality(text, box.style);
      if (q === undefined) fails++; else quality = Math.min(quality, q);
      height += bodyTextHeightPt(text, box.style);
    }
    for (const r of regions) {
      const s = r.ph?.style;
      if (r.figure.kind === "table" && s && s.x >= before.style.x - EPS && s.x < before.style.x + before.style.w) {
        height += 72 * estimateTableRowHeightsIn(r.figure.rows, s.w).reduce((a, b) => a + b, 0);
      }
    }
    tall = Math.max(tall, height);
  }
  return { fails, quality, tall };
}

/** `a` は `b` よりはっきり良いか。`line` は本文 1 行の高さ（pt）。 */
function clearlyBetter(a: Measure, b: Measure, line: number): boolean {
  if (a.fails > 0) return false; // どの幅でも入らない部品が残るなら、等幅のまま（診断が知らせる）。ほかの列へしわ寄せしない
  if (b.fails > 0) return true;
  if (a.quality >= b.quality + GAIN) return true;
  return a.quality >= b.quality - EPS && a.tall <= b.tall - GAIN_LINES * line;
}

/** 原稿の `<!-- col width=40% -->` から、列ごとの割合（合計 1）。書いていない列は残りを等しく分ける。合計が 100% で
 *  ないとき（書いた分だけで 100% 以上のときも）は、比として扱う。 */
export function writtenShares(widths: readonly (number | null)[]): number[] {
  const given = widths.reduce<number>((a, w) => a + (w ?? 0), 0);
  const open = widths.filter((w) => w === null).length;
  const rest = open > 0 && given < 100 ? (100 - given) / open : 100 / widths.length;
  const all = widths.map((w) => w ?? rest);
  const sum = all.reduce((a, b) => a + b, 0);
  return all.map((w) => w / sum);
}

/** 原稿の幅が効かない理由。 */
export type WidthSkip = "group" | "oneColumn" | "boxes" | "decorated";

/** 原稿に書いた幅の列（左から順）か、効かない理由。幅を書いていなければ undefined。 */
function writtenColumns(slide: SlideIR, layout: Columned & Obstacles): { columns: PlaceholderInfo[]; shares: number[] } | WidthSkip | undefined {
  if (!slide.columnWidths) return undefined;
  if (isGroupedSlide(slide)) return "group";
  const ordinals = columnOrdinals(slide);
  const bodies = bodyPlaceholders(layout.placeholders);
  // 列の上に全幅で置いた結論の行（body-sections）は、列ではない。中身の無い列も、書いてあれば 1 列に数える。
  const last = bodies[bodies.length - 1];
  const columns = bodies.filter((b) => Math.abs(b.style.y - last.style.y) < EPS);
  const lead = bodies.length === ordinals.length && columns.length === bodies.length - 1 ? 1 : 0;
  const written = Math.max(slide.columnWidths.length, ...ordinals.map((o) => o - lead));
  if (written < 2) return "oneColumn";
  if (columns.length !== written || !columns.every((c, i) => c.style.w > 0 && (i === 0 || sideBySide(columns[i - 1].style, c.style)))) return "boxes";
  if (!columns.slice(1).every((c, i) => stackArea([columns[i], c], layout))) return "decorated";
  const own = Array.from({ length: written }, (_, i) => slide.columnWidths![i] ?? null);
  return { columns, shares: writtenShares(own) };
}

/** 足りない枠を作るときの、列の数の上限と間隔（インチ）。 */
const MAX_ADDED = 4, COLUMN_GAP_IN = 0.4;
/** 幅を書いた列に図や表があり、本文の枠が列の数に足りないページに、列の数だけ等幅の枠を作った layout。文だけの列は
 *  body-sections が作る。足りているとき・作れないときは同じ object。 */
export function withWrittenBoxes<L extends Columned>(slide: SlideIR, layout: L & Obstacles): L {
  const figures = slideFigures(slide);
  if (!slide.columnWidths || isGroupedSlide(slide) || figures.length === 0) return layout;
  const count = Math.max(slide.columnWidths.length, ...columnOrdinals(slide));
  const bodies = bodyPlaceholders(layout.placeholders);
  if (bodies.length === 0 || bodies.length >= count || count > MAX_ADDED) return layout;
  // 画像の枠のあるレイアウトでは、画像はその枠に入る（visual-placement.imagePlaceholder）。
  if (figures.some((f) => f.kind === "image") && layout.placeholders.some((p) => placeholderRole(p) === "picture")) return layout;
  const box = stackArea(bodies, layout)?.box;
  if (!box) return layout;
  const w = (box.w - COLUMN_GAP_IN * (count - 1)) / count;
  const boxes = Array.from({ length: count }, (_, i) => ({ x: box.x + i * (w + COLUMN_GAP_IN), y: box.y, w, h: box.h }));
  const drawn = new Set(slide.placeholders.map((p) => p.idx));
  const taken = new Set(layout.placeholders.map((p) => p.idx));
  const last = bodies[bodies.length - 1];
  const added = boxes.slice(bodies.length).map((b, i) => {
    const body = extraBody(last, b, taken);
    return drawn.has(String(bodies.length + i + 1)) ? body : { ...body, shapeXml: "" }; // 図だけの列の枠は、図に置き換わる
  });
  const placed = layout.placeholders.map((p) => { const i = bodies.indexOf(p); return i < 0 ? p : { ...placeAt(p, boxes[i]), resolvedRole: "body" as const }; });
  return { ...layout, placeholders: [...placed, ...added] };
}

/** 原稿に書いた幅で列を置いた layout。幅が書いていない・効かないときは undefined。 */
export function writtenWidths<L extends Columned>(slide: SlideIR, layout: L & Obstacles): L | undefined {
  const w = writtenColumns(slide, layout);
  return w && typeof w !== "string" ? withShares(layout as L, w.columns, w.shares) : undefined;
}

/** 原稿に書いた幅が `layout` で効かない理由（効く・書いていないときは undefined）。 */
export function widthSkip(slide: SlideIR, layout: Columned & Obstacles): WidthSkip | undefined {
  const w = writtenColumns(slide, layout);
  return typeof w === "string" ? w : undefined;
}

/** 列の幅を決めた layout: 原稿に書いてあればその幅、無ければ中身に合わせる。 */
export const columnWidths = <L extends Columned>(slide: SlideIR, layout: L & Obstacles): L => writtenWidths(slide, layout) ?? contentWidths(slide, layout);

/** 列の幅を中身に合わせた layout。対象外・等幅でよいときは同じ object（byte-identical）。 */
export function contentWidths<L extends Columned>(slide: SlideIR, layout: L & Obstacles): L {
  if (slide.columnWidths || slide.arrange || slide.sectionBreak || isGroupedSlide(slide) || slideMarker(slide)) return layout;
  const figures = slideFigures(slide);
  if (figures.some((f) => f.kind === "code" || (f.kind === "image" && f.rect))) return layout;
  const columns = movableColumns(layout);
  if (!columns || columnOrdinals(slide).length !== columns.length) return layout;
  const texts = new Map(slideBindingPlan(slide, layout as unknown as LayoutInfo).assignments
    .flatMap((a) => (isBlankParagraphs(a.content.content.paragraphs) ? [] : [[a.placeholder.idx, a.content.content.paragraphs] as const])));
  const idxs = columns.map((c) => c.idx);
  const inText = idxs.filter((i) => texts.has(i)).length;
  if (inText === 0 || (inText === 1 && columns.length === 2 && placedFigures(slide).length === 1 && !texts.has(nthBody(columns, placedFigures(slide)[0].ordinal)?.idx ?? ""))) return layout;

  const line = columns[0].style.fontSize * LINE_EM;
  const now = measure(slide, layout, idxs, texts);
  let best: { layout: L; m: Measure } | undefined;
  for (const split of SPLITS[columns.length]) {
    const usable = columns.reduce((w, c) => w + c.style.w, 0);
    if (Math.min(...split) * usable * 72 < MIN_EM * GRID * columns[0].style.fontSize) continue;
    const tried = withShares(layout as L, columns, split.map((n) => n / GRID));
    const m = measure(slide, tried, idxs, texts);
    if (clearlyBetter(m, now, line) && (!best || clearlyBetter(m, best.m, line))) best = { layout: tried, m };
  }
  return best?.layout ?? layout;
}
