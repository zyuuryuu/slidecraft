/**
 * body-place.ts — 本文と図（グラフ・表・流れ図・画像、4 つまで）を 1 枚に置く、共通の選び方。純粋（R2）。
 *
 * レイアウトの枠にそのまま置いて読めるページは、何も変えない。文が多い・図が 2 つ以上ある・枠が足りないなどで、どれかが
 * 入らない・消える・小さすぎるときだけ、面（stack-area）の分け方を候補として全部作り、placement-quality で測って選ぶ。
 *
 *  - 候補: 本文を左、図を右（本文の幅 6 通り × 図の段組）／ 本文を上、図を下（図を横に並べる、2 段にする）。
 *  - 構造を守る: 本文と図は 1 つずつのまとまりのまま、書いた順に置く。図どうしは上端・下端・幅をそろえ、本文の頭と図の頭を
 *    そろえる。図を本文の途中に割り込ませたり、対応する文と図を別の面に離したりする候補は作らない。
 *  - 文字の大きさはまず変えずに探す。入る候補が無いときだけ、テンプレートの下の段の大きさ（dense-text）で探し直す。
 *  - 本文が枠に入り、図の枠が足りるレイアウトが無い・列ごとに飾りがあって面を分けられないときは、レイアウトを選ぶ所
 *    （autoSelectLayout）が oneBodyForPlacement に聞いて、本文 1 枠のレイアウトに替える。
 *
 * arrangedLayout から呼ばれ、プレビュー・書き出し・診断が同じ layout を読む（R8）。
 */
import type { FigureBlock, Paragraph, SlideIR } from "./slide-schema";
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import { pickLayout, placeholderRole, type CatalogEntry, type LayoutCatalog } from "./template-catalog";
import type { Box } from "./draw-target";
import { fieldSlotOf, slideFieldKinds } from "./field-rows";
import { cells, textAndFigures, withBoxes } from "./body-figures";
import { bodyPlaceholders } from "./visual-placement";
import { stackArea, type StackArea } from "./stack-area";
import { bodyTextFit, bodyTextHeightPt } from "./text-fit";
import { estimateTableRowHeightsIn } from "./table-layout";
import { denseStyles, withDenseText } from "./dense-text";
import { isGroupedSlide, slideMarker } from "./slide-markers";
import { placementQuality, type PlacementQuality } from "./placement-quality";

/** この点以上で、入らない部品が無ければ、もとの置き方のまま。 */
const GOOD = 0.62;
/** 置き直すのは、これだけ良くなるとき。 */
const GAIN = 0.12;
const GAP_IN = 0.4;
const INSET_IN = 0.1; // text-fit の枠の内側の余白
/** 本文の列の幅（すき間を除いた幅に対する割合）。 */
const TEXT_SHARES = [0.3, 0.36, 0.42, 0.48, 0.54, 0.6];
/** 横に 2 つ並べる図の幅の分け方。 */
const PAIR_SHARES = [0.5, 0.4, 0.6];
/** 積んだ表に渡す高さ（文字が要る高さに対する割合）。行の間に少し余裕を持たせる。 */
const TABLE_ROOM = 1.12;
const SPARE_LINES = 0.4;
/** 見積もりの余白は、ふつうの枠の余白より 7.2pt 広い。その分だけの超過では文字の大きさを変えない（行）。 */
const OVER_LINES = 0.3;

type Obstacles = Partial<Pick<LayoutInfo, "decorations" | "images" | "staticTexts">>;
type Placeable = Pick<LayoutInfo, "placeholders">;
interface Placed<L> { layout: L; q: PlacementQuality }

/** `a` のほうが読みやすいか。`by` = 点の差がこれを超えるときだけ「良い」とする。 */
function better(a: PlacementQuality, b: PlacementQuality, by = 0): boolean {
  if (a.textFits !== b.textFits) return a.textFits;
  if (a.fails !== b.fails) return a.fails < b.fails;
  if (Math.abs(a.quality - b.quality) > Math.max(by, 1e-6)) return a.quality > b.quality;
  return by === 0 && a.figures > b.figures + 1e-6;
}

/** 結論の行の枠が無いテンプレートでは、その行が本文の先頭に入る（field-rescue）。測るときも一緒に数える。 */
function drawnText(slide: SlideIR, layout: Placeable, text: readonly Paragraph[] | undefined): readonly Paragraph[] | undefined {
  const callout = layout.placeholders.some((p) => fieldSlotOf(p) === "callout") ? undefined : slide.placeholders.find((p) => p.idx === "callout");
  return text && callout ? [...callout.paragraphs, ...text] : text;
}

/** 図を縦に積む。表は文字が要る高さだけを取り、残りをほかの図が等しく分ける（しわ寄せが 1 つの図に集まらない）。 */
function piled(box: Box, figures: readonly FigureBlock[]): Box[] {
  const natural = figures.map((f) => (f.kind === "table" ? estimateTableRowHeightsIn(f.rows, box.w).reduce((a, b) => a + b, 0) * TABLE_ROOM : undefined));
  const flexible = natural.filter((h) => h === undefined).length;
  const left = box.h - GAP_IN * (figures.length - 1) - natural.reduce<number>((a, h) => a + (h ?? 0), 0);
  if (flexible === 0 || left <= 0) return cells(box, figures.length, 1);
  let y = box.y;
  return natural.map((h) => { const b = { ...box, y, h: h ?? left / flexible }; y += b.h + GAP_IN; return b; });
}

/** 図を `box` に並べる候補。 */
function grids(box: Box, figures: readonly FigureBlock[]): Box[][] {
  const n = figures.length;
  if (n === 1) return [[box]];
  if (n === 2) {
    const w = box.w - GAP_IN;
    return [...PAIR_SHARES.map((s) => [{ ...box, w: w * s }, { ...box, x: box.x + w * s + GAP_IN, w: w * (1 - s) }]), piled(box, figures)];
  }
  return [cells(box, n, n), cells(box, n, 2), piled(box, figures)];
}

/** 面を本文（あれば先頭）と図に分ける候補。 */
function divisions(text: readonly Paragraph[] | undefined, figures: readonly FigureBlock[], { box, style }: StackArea): Box[][] {
  if (!text) return grids(box, figures);
  const usable = box.w - GAP_IN;
  const beside = TEXT_SHARES.flatMap((s) => {
    const w = usable * s;
    return grids({ ...box, x: box.x + w + GAP_IN, w: usable - w }, figures).map((g) => [{ ...box, w }, ...g]);
  });
  const spare = (style.fontSize * 1.2 * SPARE_LINES) / 72;
  const top = bodyTextHeightPt(text, { ...style, w: box.w }) / 72 + 2 * INSET_IN + spare;
  const room = { ...box, y: box.y + top + GAP_IN / 2, h: box.h - top - GAP_IN / 2 };
  const below = room.h > 0 ? grids(room, figures).map((g) => [{ ...box, h: top }, ...g]) : [];
  return [...beside, ...below];
}

/** いちばん読みやすい分け方。もとの大きさで読みやすく入るものがあれば、小さい段は試さない。 */
function solve<L extends Placeable>(slide: SlideIR, layout: L, area: StackArea): Placed<L> | undefined {
  const page = textAndFigures(slide);
  if (!page) return undefined;
  const bodies = bodyPlaceholders(layout.placeholders);
  const text = drawnText(slide, layout, page.text);
  let found: Placed<L> | undefined;
  for (const style of [area.style, ...denseStyles(area.style)]) {
    let best: Placed<L> | undefined;
    for (const boxes of divisions(text, page.figures, { box: area.box, style })) {
      const placed = withBoxes(layout, bodies.slice(0, boxes.length), boxes);
      const now = style === area.style ? placed : { ...placed, placeholders: denseBodies(placed.placeholders, style, page.text ? [bodies[0].idx] : []) };
      const q = placementQuality(slide, now, text);
      if (!best || better(q, best.q)) best = { layout: now, q };
    }
    if (best && (!found || better(best.q, found.q, GAIN))) found = best;
    if (found?.q.fails === 0 && found.q.quality >= GOOD) break;
  }
  return found;
}

const denseBodies = (all: readonly PlaceholderInfo[], style: Pick<StackArea["style"], "fontSize" | "levelFontSizes">, idxs: readonly string[]) =>
  all.map((p) => (idxs.includes(p.idx) ? withDenseText(p, style) : p));

/** `base`（これまでの置き方）で読みにくいとき、面を分け直した layout。読めるとき・良くならないときは `base` のまま。
 *  `layout` は分け直す前の layout（面の元）。 */
export function placedLayout<L extends Placeable>(slide: SlideIR, layout: L & Obstacles, base: L): L {
  const page = textAndFigures(slide);
  if (page && !(page.figures.some((f) => f.kind === "image") && layout.placeholders.some((p) => placeholderRole(p) === "picture"))) {
    const now = placementQuality(slide, base, drawnText(slide, base, page.text));
    if (now.fails === 0 && now.quality >= GOOD) return base;
    const area = stackArea(bodyPlaceholders(layout.placeholders), layout);
    const best = area && solve<L>(slide, layout, area);
    if (best?.q.textFits && better(best.q, now, GAIN)) return best.layout;
  }
  return denseColumns(slide, base);
}

/** 文の枠のどれかに入りきらないページを、全部の文の枠を同じだけ下の段の大きさにして入れる。どの段でも入らないときは、いちばん下の段で描き、
 *  残りのはみ出しは診断が知らせる（原稿の 1 枚は 1 枚のまま。ページは割らない）。 */
export function denseColumns<L extends Placeable>(slide: SlideIR, layout: L): L {
  if (isGroupedSlide(slide) || slideMarker(slide) || slide.placeholders.some((p) => p.idx === "0")) return layout;
  const bodies = bodyPlaceholders(layout.placeholders);
  const texts = slide.placeholders.filter((p) => /^[1-9]$/.test(p.idx)).flatMap((p) => {
    const ph = bodies[Number(p.idx) - 1];
    return ph ? [{ ph, paragraphs: p.idx === "1" ? drawnText(slide, layout, p.paragraphs)! : p.paragraphs }] : [];
  });
  const over = (sizes?: Pick<StackArea["style"], "fontSize" | "levelFontSizes">) => texts.some(({ ph, paragraphs }) => {
    const { lines, maxLines } = bodyTextFit(paragraphs, { ...ph.style, ...(sizes ? { fontSize: sizes.fontSize, levelFontSizes: sizes.levelFontSizes } : {}) });
    return lines > maxLines + (sizes ? 0 : OVER_LINES);
  });
  if (texts.length === 0 || texts.some(({ ph }) => ph.style.fontSize !== texts[0].ph.style.fontSize) || !over()) return layout;
  const steps = denseStyles(texts[0].ph.style);
  const sizes = steps.find((s) => !over(s)) ?? steps[steps.length - 1];
  return sizes ? { ...layout, placeholders: denseBodies(layout.placeholders, sizes, texts.map((t) => t.ph.idx)) } : layout;
}

/** 選ばれたレイアウトでは読めず、面を分け直すこともできないとき、代わりに使う本文 1 枠のレイアウト。替えないときは undefined。 */
export function oneBodyForPlacement(slide: SlideIR, chosen: CatalogEntry, catalog: LayoutCatalog): CatalogEntry | undefined {
  const page = chosen.stack ? undefined : textAndFigures(slide);
  if (!page || slide.arrange || (page.figures.some((f) => f.kind === "image") && chosen.placeholders.some((p) => p.role === "picture"))) return undefined;
  const now = placementQuality(slide, asLayout(chosen), page.text);
  if (now.fails === 0 && now.quality >= GOOD) return undefined;
  // 同じマスターの中で選び、まとめ・出典の行が入る枠を失わない（#99・#397）。
  const rows = slideFieldKinds(slide).filter((k) => chosen.fieldSlots?.some((f) => f.kind === k));
  const holds = (e: CatalogEntry) => rows.every((k) => e.fieldSlots?.some((f) => f.kind === k && f.bodyOrdinal === undefined));
  const one = pickLayout(catalog.filter((e) => e.bodyCount === 1 && e.stack && e.hasTitle && e.master === chosen.master && holds(e)), "content", 1);
  const best = one && solve(slide, asLayout(one), one.stack!);
  return best?.q.textFits && better(best.q, now, GAIN) ? one : undefined;
}

/** カタログの 1 件を、測れる形（本文の枠だけの layout）にする。 */
function asLayout(e: CatalogEntry): Placeable {
  const bodies = e.placeholders.filter((p) => p.role === "body");
  return {
    placeholders: e.bodyBoxes.map((box, i): PlaceholderInfo => {
      const style = { ...(bodies[i]?.style ?? e.stack?.style), ...box } as PlaceholderInfo["style"];
      return { idx: String(i + 1), name: "", type: "body", shapeXml: "", style, resolvedRole: "body" };
    }),
  };
}
