/**
 * panel-settle.ts — 内容の少ない比較・数値・手順・カードの面の余りを、文字の大きさ、余白、行の間に配る（純粋ロジック R2）。
 *
 * 面を中身の高さまで低くすると、空きがページの下へ移るだけになる。面の高さは変えず、次の順で埋める。
 *  1. 比較・数値・手順の面は、本文がその枠の FILL に届かないとき、中の文字を MAX_ENLARGE 倍まで大きくする（オーナー決定 2026-12-28。
 *     それまでの「ページごとに文字の大きさを変えない」（#977）の例外で、箇条書きだけのページは今も変えない）。
 *     見出しはページの題名より大きくせず、本文は見出しとの差が分かる大きさに留める。
 *  2. 見出しと本文の間をどの型でも同じにし、残りを上の余白（数値では、数値の下にも）に配る。
 * 並ぶ面は、同じ段の枠を同じ大きさにし、同じだけ動かす。行の数が増える大きさにはしない。
 *
 * 高さを決めた面（template-finish の PANEL_H）だけが対象。中身が多くて面を伸ばしたスライドと、図のあるスライドは変えない。
 */
import type { SlideIR } from "./slide-schema";
import type { DecoRect, PlaceholderInfo } from "./template-loader";
import { FILL } from "./body-balance";
import { placeAt } from "./body-split";
import { placedFigures } from "./figure-placement";
import { bottomOf, boundParagraphs, slotsOn, textHeightIn, type Layout } from "./panel-fit";
import { titlePtOf } from "./panel-heads";
import { hasShortPanels, PANEL_PAD_Y } from "./template-finish";
import { paragraphSizePt, paragraphWidthIn } from "./text-fit";
import { DEFAULT_INSETS } from "./text-insets";
import { LINE_HEIGHT, measureLines } from "./title-fit";

export const MAX_ENLARGE = 1.25;
const ENLARGED = /^(Compare|KPI|Process)\./;
/** これより余りが少なければ、配り直さない。大きくした後にも、これだけは残す。 */
const MIN_FREE = 0.4;
/** 大きくした見出しは、ページの題名のこの割合まで。本文は、見出しとの差が分かるように見出しのこの割合まで。 */
export const HEAD_TO_TITLE = 0.95;
const BODY_TO_HEAD = 0.87;
/** 見出しの文字の下端から、本文の枠の文字の上端まで（inch）。比較でも手順でもカードでも同じ。 */
const HEAD_GAP = 0.36;
/** 余りのうち、数値とその下の文の間に足す分と、上の余白に足す分。数値は面の中ほどへ、ほかは MAX_LEAD まで下げる。 */
const VALUE_GAP = { share: 0.1, max: 0.2 };
const LEAD = 0.45;
const MAX_LEAD = 0.95;

interface Column { panel: DecoRect; slots: PlaceholderInfo[] }

/** 段 `row` の枠を大きくし、下の段をその分だけ下げた列。いちばん下の枠は、下端を保って縮める。 */
function withRowPt(col: Column, row: number, pt: number): Column {
  const from = col.slots[row];
  if (!from) return col;
  const last = col.slots.length - 1;
  const grow = row === last ? 0 : from.style.h * (pt / from.style.fontSize - 1);
  return { ...col, slots: col.slots.map((p, i) => {
    if (i < row) return p;
    if (i === row) return { ...placeAt({ ...p, style: { ...p.style, fontSize: pt } }, { x: p.style.x, y: p.style.y, w: p.style.w, h: p.style.h + grow }), slideSized: true };
    return placeAt(p, { ...p.style, y: p.style.y + grow, h: i === last ? p.style.h - grow : p.style.h });
  }) };
}

interface Panels<L> { name: string; columns: Column[]; withSlots: (cols: readonly Column[]) => L; freeIn: (cols: readonly Column[]) => number; bound: (cols: readonly Column[]) => ReturnType<typeof boundParagraphs> }

function panelsOf<L extends Layout>(slide: SlideIR, layout: L): Panels<L> | undefined {
  const name = layout.name ?? "";
  const panels = (layout.decorations ?? []).filter((d) => d.panelXml);
  if (panels.length === 0 || !hasShortPanels(name) || (layout.slidePanels ?? []).some((d) => d.panelXml) || placedFigures(slide).length > 0) return undefined;
  const withSlots = (cols: readonly Column[]): L => {
    const moved = new Map(cols.flatMap((c) => c.slots.map((p) => [p.idx, p] as const)));
    return { ...layout, placeholders: layout.placeholders.map((p) => moved.get(p.idx) ?? p) };
  };
  const bound = (cols: readonly Column[]) => boundParagraphs(slide, withSlots(cols));
  /** いちばん中身の多い面の余り（inch）。中身が無ければ -Infinity。 */
  const freeIn = (cols: readonly Column[]): number => {
    const text = bound(cols);
    const free = cols.flatMap(({ panel, slots }) => {
      const last = slots.filter((p) => text.has(p.idx)).pop();
      return last ? [bottomOf(panel) - PANEL_PAD_Y - last.style.y - textHeightIn(text.get(last.idx)!, last)] : [];
    });
    return free.length ? Math.min(...free) : -Infinity;
  };
  const columns = panels.map((panel) => ({ panel, slots: slotsOn(panel, layout.placeholders) }));
  const text = boundParagraphs(slide, layout);
  if (columns.some(({ slots }) => slots.slice(0, -1).some((p) => (text.get(p.idx)?.length ?? 0) > 1))) return undefined; // 見出しの枠に本文まで入った原稿は、並びが読めない
  return { name, columns, withSlots, freeIn, bound };
}

/** 中の文字を大きくした layout。項目の間を広げる（body-balance）より先に呼ぶ。対象外なら同じ object。 */
export function enlargePanelText<L extends Layout>(slide: SlideIR, layout: L): L {
  const at = panelsOf(slide, layout);
  if (!at || !ENLARGED.test(at.name) || at.freeIn(at.columns) <= (1 - FILL) * Math.max(...at.columns.map((c) => c.slots.at(-1)?.style.h ?? 0))) return layout;
  if ([...at.bound(at.columns).values()].some((ps) => ps.some((p) => p.bullet && p.level))) return layout; // 入れ子の段は、枠に 1 つの大きさでは書けない
  /** 段 `row` の段落ごとの、見積もりの行数と、入れた改行の数（見積もりは狭めに測るので、実際には 1 行の段落も 2 行と数える）。 */
  const rowLines = (cols: readonly Column[], row: number): number[] => {
    const text = at.bound(cols);
    return cols.flatMap(({ slots }) => {
      const p = slots[row];
      return ((p && text.get(p.idx)) ?? []).flatMap((q) => [
        measureLines([q], { w: paragraphWidthIn(q, p.style), h: 0 }, paragraphSizePt(q, p.style)).lines,
        q.segments.reduce((n, s) => n + s.text.split("\n").length - 1, 0),
      ]);
    });
  };
  const kpi = at.name.startsWith("KPI.");
  const rows = Math.max(...at.columns.map((c) => c.slots.length));
  let columns = at.columns;
  let limit = kpi ? Infinity : titlePtOf(slide, layout) * HEAD_TO_TITLE;
  for (let row = 0; row < rows; row++) {
    const first = columns.find((c) => c.slots[row])!.slots[row];
    if (first.badge) continue;
    const base = first.style.fontSize;
    const lines = rowLines(columns, row);
    const heading = row < rows - 1;
    let pt = Math.floor(Math.min(base * MAX_ENLARGE, limit));
    const fits = (cols: readonly Column[]) => at.freeIn(cols) >= MIN_FREE && rowLines(cols, row).every((n, i) => n <= lines[i]);
    if (heading && lines.some((n) => n > 1)) pt = base; // 折れる見出し・数値は、これ以上大きくしない
    while (pt > base && !fits(columns.map((c) => withRowPt(c, row, pt)))) pt--;
    if (pt > base) columns = columns.map((c) => withRowPt(c, row, pt));
    if (heading && !kpi) limit = Math.max(pt, base) * BODY_TO_HEAD; // 数値は本文よりずっと大きいので、本文を抑えない
  }
  return columns === at.columns ? layout : at.withSlots(columns);
}

/** 見出しの文字のすぐ下に本文を置く列（どの面も同じ高さ）。見出しの枠の高さは型ごとに違うので、文字の下端から測る。 */
function withHeadGap(columns: readonly Column[], text: ReturnType<typeof boundParagraphs>): Column[] {
  const lineCount = (p: PlaceholderInfo) => (text.get(p.idx) ?? []).reduce((n, q) => n + q.segments.reduce((k, s) => k + s.text.split("\n").length - 1, 1), 0);
  const lines = Math.max(1, ...columns.map((c) => lineCount(c.slots.at(-2)!)));
  return columns.map((c) => {
    const head = c.slots.at(-2)!, body = c.slots.at(-1)!;
    const textBottom = head.style.y + (head.style.insets ?? DEFAULT_INSETS).t + (lines * head.style.fontSize * LINE_HEIGHT) / 72;
    const y = Math.max(bottomOf(head.style), textBottom + HEAD_GAP - (body.style.insets ?? DEFAULT_INSETS).t);
    return { ...c, slots: [...c.slots.slice(0, -1), placeAt(body, { ...body.style, y, h: bottomOf(body.style) - y })] };
  });
}

/** 残った余りを、上の余白と見出しの下に配った layout。対象外なら同じ object。 */
export function settlePanels<L extends Layout>(slide: SlideIR, layout: L): L {
  const at = panelsOf(slide, layout);
  if (!at || at.freeIn(at.columns) < MIN_FREE) return layout;
  const kpi = at.name.startsWith("KPI.");
  const headed = !kpi && at.columns.every((c) => c.slots.length > 1);
  const columns = headed ? withHeadGap(at.columns, at.bound(at.columns)) : at.columns;
  const free = at.freeIn(columns);
  const gap = headed ? 0 : Math.min(VALUE_GAP.max, free * VALUE_GAP.share);
  const lead = Math.max(0, Math.min((free - gap) * LEAD, kpi ? Infinity : MAX_LEAD));
  return at.withSlots(columns.map((c) => ({ ...c, slots: c.slots.map((p, i) => {
    const last = i === c.slots.length - 1;
    const dy = lead + (i > 0 && last ? gap : 0);
    return placeAt(p, { ...p.style, y: p.style.y + dy, h: last ? p.style.h - dy : p.style.h });
  }) })));
}
