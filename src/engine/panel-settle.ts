/**
 * panel-settle.ts — 内容の少ない比較・数値・手順・カードの面の余りを、文字の大きさ、余白、行の間に配る（純粋ロジック R2）。
 *
 * 面を中身の高さまで低くすると、空きがページの下へ移るだけになる。面の高さは変えず、次の順で埋める。
 *  1. 比較・数値・手順の面は、本文がその枠の FILL に届かないとき、中の文字を MAX_ENLARGE 倍まで大きくする（オーナー決定 2026-12-28。
 *     それまでの「ページごとに文字の大きさを変えない」（#977）の例外で、箇条書きだけのページは今も変えない）。
 *  2. 残りを、上の余白と、見出し（数値）の下に配る。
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
import { hasShortPanels, PANEL_PAD_Y } from "./template-finish";
import { paragraphSizePt, paragraphWidthIn } from "./text-fit";
import { measureLines } from "./title-fit";

export const MAX_ENLARGE = 1.25;
const ENLARGED = /^(Compare|KPI|Process)\./;
/** これより余りが少なければ、配り直さない。大きくした後にも、これだけは残す。 */
const MIN_FREE = 0.4;
/** 余りのうち、見出し（数値）とその下の文の間に足す分と、上の余白に足す分。数値は面の中ほどへ、ほかは MAX_LEAD まで下げる。 */
const HEAD_GAP = { share: 0.1, max: 0.2 };
const LEAD = 0.4;
const MAX_LEAD = 0.6;

interface Column { panel: DecoRect; slots: PlaceholderInfo[] }

/** 段 `row` の枠を大きくし、下の段をその分だけ下げた列。いちばん下の枠は、下端を保って縮める。 */
function withRowPt(col: Column, row: number, pt: number): Column {
  const from = col.slots[row];
  if (!from) return col;
  const last = col.slots.length - 1;
  const grow = row === last ? 0 : from.style.h * (pt / from.style.fontSize - 1);
  return { ...col, slots: col.slots.map((p, i) => {
    if (i < row) return p;
    if (i === row) return { ...placeAt({ ...p, style: { ...p.style, fontSize: pt } }, { x: p.style.x, y: p.style.y, w: p.style.w, h: p.style.h + grow }), enlarged: true };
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
  let limit = MAX_ENLARGE; // 本文だけが大きくなって、見出しとの差が縮まらないように、見出しの倍率を本文の上限にする
  for (let row = 0; row < rows; row++) {
    const first = columns.find((c) => c.slots[row])!.slots[row];
    if (first.badge) continue;
    const base = first.style.fontSize;
    const lines = rowLines(columns, row);
    const heading = row < rows - 1;
    let pt = Math.floor(base * limit);
    const fits = (cols: readonly Column[]) => at.freeIn(cols) >= MIN_FREE && rowLines(cols, row).every((n, i) => n <= lines[i]);
    if (heading && lines.some((n) => n > 1)) pt = base; // 折れる見出し・数値は、これ以上大きくしない
    while (pt > base && !fits(columns.map((c) => withRowPt(c, row, pt)))) pt--;
    if (pt > base) columns = columns.map((c) => withRowPt(c, row, pt));
    if (heading && !kpi) limit = Math.max(1, Math.min(limit, pt / base)); // 数値は本文よりずっと大きいので、本文を抑えない
  }
  return columns === at.columns ? layout : at.withSlots(columns);
}

/** 残った余りを、上の余白と見出しの下に配った layout。対象外なら同じ object。 */
export function settlePanels<L extends Layout>(slide: SlideIR, layout: L): L {
  const at = panelsOf(slide, layout);
  const free = at ? at.freeIn(at.columns) : 0;
  if (!at || free < MIN_FREE) return layout;
  const headGap = Math.min(HEAD_GAP.max, free * HEAD_GAP.share);
  const lead = Math.min((free - headGap) * LEAD, at.name.startsWith("KPI.") ? Infinity : MAX_LEAD);
  return at.withSlots(at.columns.map((c) => ({ ...c, slots: c.slots.map((p, i) => {
    const last = i === c.slots.length - 1;
    const dy = lead + (i > 0 && last ? headGap : 0);
    return placeAt(p, { ...p.style, y: p.style.y + dy, h: last ? p.style.h - dy : p.style.h });
  }) })));
}
