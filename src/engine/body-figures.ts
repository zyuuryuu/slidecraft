/**
 * body-figures.ts — #1111: 本文と図が、テンプレートの本文枠の数より多いページを、消さずに並べる。
 *
 * 会社のテンプレートは 2 列までのものが多く、「本文＋図 2 つ」では 2 つ目の図の置き場が無かった。本文 1 枠しか無い
 * テンプレートでは「本文＋グラフ 1 つ」でも消えた。そこで、文章と図を積んでよい面（stack-area）の中を、このスライドだけ
 * 分け直す: 本文を上に全幅で、図を下に同じ幅・同じすき間で並べる。本文が長くて図が低くなるときは、本文を左、図を右に積む。
 *
 *  - 枠が足りているレイアウトは同じ object を返す（byte-identical）。
 *  - 面を合わせられない 2 列や、図の入る枠が見出し用の細い枠になるレイアウト（Office の「比較」）は、レイアウトを選ぶ所が
 *    oneBodyForFigures に聞いて本文 1 枠のレイアウトに替える。
 *  - 図の枠が小さくなりすぎるときは分けない。置けない図は、これまでどおり診断（figure-dropped）が知らせる。
 *
 * arrangedLayout から呼ばれ、プレビュー・書き出し・診断が同じ layout を読む（R8）。純粋（R2）。
 */
import { insetHeightIn } from "./text-insets";
import type { FigureBlock, Paragraph, SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import { pickLayout, placeholderRole, type CatalogEntry, type LayoutCatalog } from "./template-catalog";
import type { Box } from "./draw-target";
import { placeAt } from "./body-split";
import { placedFigures } from "./figure-placement";
import { isGroupedSlide, slideMarker } from "./slide-markers";
import { stackArea, type StackArea } from "./stack-area";
import { bodyTextHeightPt } from "./text-fit";
import { bodyPlaceholders } from "./visual-placement";

const GAP_IN = 0.3;
/** 本文を左に置くときの幅（面の幅に対する割合）。 */
const TEXT_SHARE = 0.36;
/** 上に本文、下に図を置いて、図の高さが面のこの割合以上なら、その並べ方にする。 */
const ROOMY_SHARE = 0.42;
/** 図の枠の下限（面の幅・高さに対する割合）。 */
const MIN_W_SHARE = 0.18;
const MIN_H_SHARE = 0.25;
const MAX_FIGURES = 4;

export interface Page { text?: Paragraph[]; figures: FigureBlock[] }

/** 本文（あれば 1 つ）と図のページ。図は書いた順。項目ごとの組・印・コードのあるページは対象外。 */
export function textAndFigures(slide: SlideIR): Page | undefined {
  if (isGroupedSlide(slide) || slideMarker(slide)) return undefined;
  const body = slide.placeholders.filter((p) => /^[1-9]$/.test(p.idx));
  if (body.length > 1 || (body.length === 1 && body[0].idx !== "1")) return undefined;
  const placed = placedFigures(slide);
  const first = body.length + 1;
  const inOrder = placed.every((p, i) => p.ordinal === String(first + i));
  const placeable = placed.every(({ figure: f }) => f.kind !== "code" && !(f.kind === "image" && f.rect));
  if (placed.length === 0 || placed.length > MAX_FIGURES || !inOrder || !placeable) return undefined;
  return { ...(body[0] ? { text: body[0].paragraphs } : {}), figures: placed.map((p) => p.figure) };
}
const regionsOf = (page: Page) => page.figures.length + (page.text ? 1 : 0);

/** `box` を同じ大きさのマスに分ける（左上から右へ）。 */
export function cells(box: Box, count: number, cols: number): Box[] {
  const rows = Math.ceil(count / cols);
  const w = (box.w - GAP_IN * (cols - 1)) / cols, h = (box.h - GAP_IN * (rows - 1)) / rows;
  return Array.from({ length: count }, (_, i) => ({ x: box.x + (i % cols) * (w + GAP_IN), y: box.y + Math.floor(i / cols) * (h + GAP_IN), w, h }));
}

/** 面を、本文の枠（あれば先頭）と図の枠に分ける。図が小さくなりすぎるときは undefined。 */
function divide(page: Page, { box, style }: StackArea): Box[] | undefined {
  const n = page.figures.length;
  const ok = (b: Box[]) => b.every((c) => c.w >= box.w * MIN_W_SHARE && c.h >= box.h * MIN_H_SHARE);
  const across = n <= 3 ? n : 2;
  if (!page.text) {
    const only = cells(box, n, across);
    return ok(only) ? only : undefined;
  }
  const textH = (w: number) => bodyTextHeightPt(page.text!, { ...style, w }) / 72 + insetHeightIn(style);
  const top = textH(box.w);
  const below = cells({ ...box, y: box.y + top + GAP_IN, h: box.h - top - GAP_IN }, n, across);
  const over = ok(below) ? [{ ...box, h: top + GAP_IN / 2 }, ...below] : undefined;
  if (over && below[0].h >= box.h * ROOMY_SHARE) return over;
  const w = box.w * TEXT_SHARE;
  const right = cells({ ...box, x: box.x + w + GAP_IN, w: box.w - w - GAP_IN }, n, n <= 2 ? 1 : 2);
  const beside = ok(right) && textH(w) <= box.h ? [{ ...box, w }, ...right] : undefined;
  if (!over || !beside) return over ?? beside;
  return right[0].w * right[0].h > below[0].w * below[0].h ? beside : over;
}

/** 本文と図の全部に枠を用意した layout。足りているとき・分けられないときは同じ object。 */
export function figuresLayout<L extends Pick<LayoutInfo, "placeholders">>(slide: SlideIR, layout: L & Partial<Pick<LayoutInfo, "decorations" | "images" | "staticTexts">>): L {
  const bodies = bodyPlaceholders(layout.placeholders);
  const page = bodies.length > 0 && bodies.length <= 2 ? textAndFigures(slide) : undefined;
  if (!page || regionsOf(page) <= bodies.length) return layout;
  // 画像の枠のあるレイアウトでは、画像はそこに入る（visual-placement.imagePlaceholder）。
  if (page.figures.some((f) => f.kind === "image") && layout.placeholders.some((p) => placeholderRole(p) === "picture")) return layout;
  const area = stackArea(bodies, layout);
  const boxes = area && divide(page, area);
  if (!boxes) return layout;
  return withBoxes(layout, bodies, boxes);
}

/** 本文の枠を `boxes`（番号順）に置き直した layout。足りない枠は足す。 */
export function withBoxes<L extends Pick<LayoutInfo, "placeholders">>(layout: L, bodies: readonly PlaceholderInfo[], boxes: readonly Box[]): L {
  const last = bodies[bodies.length - 1];
  const taken = new Set(layout.placeholders.map((p) => p.idx));
  let next = Number(`${last.idx}855`); // 本文より長い番号は、本文の後に並ぶ（sortByIdx: 桁数が先）
  const added = boxes.slice(bodies.length).map((box): PlaceholderInfo => {
    while (taken.has(String(next))) next++;
    // 図に置き換わるので、枠そのものは描かれない（body-split と同じ）。
    return { ...last, idx: String(next++), name: `${last.name} (図)`, style: { ...last.style, ...box }, shapeXml: "", resolvedRole: "body" };
  });
  const placed = layout.placeholders.map((p) => {
    const i = bodies.indexOf(p);
    return i < 0 ? p : { ...placeAt(p, boxes[i]), resolvedRole: "body" as const };
  });
  return { ...layout, placeholders: [...placed, ...added] };
}

/** 選ばれたレイアウトに図の入る大きさの枠が足りず、面を分け直すこともできないとき、代わりに使う本文 1 枠のレイアウト。 */
export function oneBodyForFigures(slide: SlideIR, chosen: CatalogEntry, catalog: LayoutCatalog): CatalogEntry | undefined {
  const page = textAndFigures(slide);
  if (!page) return undefined;
  const need = regionsOf(page);
  if (chosen.bodyCount < need) {
    if (chosen.stack && divide(page, chosen.stack)) return undefined;
  } else {
    const areas = chosen.bodyBoxes.map((b) => b.w * b.h);
    const largest = Math.max(...areas);
    if (areas.slice(page.text ? 1 : 0, need).every((a) => a * 4 >= largest)) return undefined;
  }
  if (page.figures.some((f) => f.kind === "image") && chosen.placeholders.some((p) => p.role === "picture")) return undefined;
  const one = pickLayout(catalog.filter((e) => e.bodyCount === 1 && e.stack && e.hasTitle), "content", 1);
  return one && divide(page, one.stack!) ? one : undefined;
}
