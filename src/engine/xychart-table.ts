/**
 * xychart-table.ts — the figures and words in line with the bars (`table`): columns right of sideways bars, rows under
 * the category names of an upright chart, like PowerPoint's data table but with any text. What to show, how much room
 * it takes and where each cell goes; xychart-marks-paint draws it over both forms.
 *
 * Inches of the chart's layout. Pure logic (R2).
 */
import type { XyChart } from "./schema-charts";
import { wrapWords } from "./chart-names";
import { estTextWidth, type Box } from "./draw-target";
import { isHorizontal, isRight, labelDecimals, labelText, stackTotals } from "./xychart-data";

type Pt = { x: number; y: number };
export interface TableCell { box: Box; lines: string[]; align: "left" | "center" | "right"; /** the colour of its highlighted category */ strong?: string; head?: boolean }
export interface TableMarks { cells: TableCell[]; rules: { from: Pt; to: Pt }[]; bands: { box: Box; color: string }[] }

export const CELL_PT = 9;
const LINE = 0.17;
const PAD_Y = 0.08;
const PAD_X = 0.18;
/** Between the cells of two neighbours under an upright chart, where width decides how a sentence breaks. */
const UNDER_PAD = 0.1;
/** Widest column beside sideways bars, and the share of the chart's width all of them take at most. */
const COLUMN_MAX = 2.6;
const TABLE_SHARE = 0.6;
/** Narrowest slot of an upright chart whose cells hold sentences. */
const CELL_MIN = 0.85;
const ROW_NAME_MAX = 1.1;
/** Between the bars (or their values) and the first column. */
const GAP = 0.15;

const width = (text: string) => estTextWidth(text, CELL_PT) / 72 + 0.02;
const wrap = (text: string, w: number) => wrapWords(text, w, CELL_PT);
const widest = (lines: readonly string[]) => Math.max(0, ...lines.flatMap((t) => t.split("\n")).map(width));
/** A figure, with its sign, unit or arrow: these line up at the right. */
const isFigure = (t: string) => /^[+\-−–±▲△▼¥$€約]?\s*[+\-−]?[\d０-９][\d,.，．]*\s*\D{0,3}$/.test(t.trim()) || /^[-−–]?$/.test(t.trim());

/** The columns (rows of an upright chart) with something in them, cut to the categories. */
export function tableOf(x: XyChart | undefined): { name: string; values: string[] }[] {
  const n = x?.categories.length ?? 0;
  return (x?.table ?? []).filter((t) => n > 0 && t.values.slice(0, n).some((v) => v.trim())).map((t) => ({ name: t.name, values: Array.from({ length: n }, (_, i) => t.values[i] ?? "") }));
}

/** With the values written at the bars and more figures in line with them, the axis' numbers say nothing new. */
export const hidesAxis = (x: XyChart | undefined): boolean => !!x?.labels && tableOf(x).length > 0 && !x.series.some((_, i) => isRight(x, i));

const lines = (cells: readonly string[][]) => Math.max(1, ...cells.map((c) => c.length));

/** The columns beside sideways bars in a chart `chartW` wide. */
function columns(x: XyChart, chartW: number) {
  const cols = tableOf(x);
  const natural = cols.map((c) => Math.min(COLUMN_MAX, widest([c.name, ...c.values])) + PAD_X);
  const room = chartW * TABLE_SHARE;
  let cap = Math.max(0, ...natural);
  const total = () => natural.reduce((s, w) => s + Math.min(w, cap), 0);
  while (total() > room && cap > 0.6) cap -= 0.05;
  return cols.map((c, i) => {
    const w = Math.min(natural[i], cap);
    return { ...c, w, head: wrap(c.name, w - PAD_X), cells: c.values.map((v) => wrap(v, w - PAD_X)) };
  });
}

/** What the values at the ends of sideways bars take beyond the longest bar. */
function valueRoom(x: XyChart): number {
  if (!x.labels) return 0;
  const d = labelDecimals(x);
  const texts = [...x.series.filter((s) => s.kind === "bar").flatMap((s) => s.values), ...stackTotals(x).map((t) => t.value)].map((v) => labelText(v, d));
  return Math.max(0, ...texts.map((t) => estTextWidth(t, 10) / 72)) + 0.12;
}

/** Room beside sideways bars: the row above them for the column names, the width, and the height a category needs. */
export function tableBeside(x: XyChart | undefined, chartW: number): { w: number; head: number; row: number } {
  if (!x || !isHorizontal(x) || !tableOf(x).length) return { w: 0, head: 0, row: 0 };
  const cols = columns(x, chartW);
  return {
    w: valueRoom(x) + GAP + cols.reduce((s, c) => s + c.w, 0),
    head: cols.some((c) => c.head.length) ? lines(cols.map((c) => c.head)) * LINE + PAD_Y : 0,
    row: Math.max(...cols.map((c) => lines(c.cells))) * LINE + PAD_Y,
  };
}

/** Room under an upright chart: the column of the row names, and the slot a category needs. */
export function tableUnder(x: XyChart | undefined): { nameW: number; slot: number } {
  if (!x || isHorizontal(x)) return { nameW: 0, slot: 0 };
  const rows = tableOf(x);
  if (!rows.length) return { nameW: 0, slot: 0 };
  return { nameW: Math.min(ROW_NAME_MAX, widest(rows.map((r) => r.name))) + 0.1, slot: Math.min(CELL_MIN, widest(rows.flatMap((r) => r.values)) + UNDER_PAD) };
}
const underRows = (x: XyChart, slotW: number) => tableOf(x).map((r) => {
  const head = wrap(r.name, ROW_NAME_MAX);
  const cells = r.values.map((v) => wrap(v, slotW - UNDER_PAD));
  return { head, cells, h: lines([head, ...cells]) * LINE + PAD_Y };
});
/** Height of the rows under an upright chart. */
export const underHeight = (x: XyChart | undefined, slotW: number): number =>
  !x || isHorizontal(x) ? 0 : underRows(x, slotW).reduce((s, r) => s + r.h, 0) + (tableOf(x).length ? 0.06 : 0);

export interface TablePlot {
  x0: number; x1: number; yTop: number; yBot: number;
  slotAt: (ci: number) => number; slotW: number;
  chartW: number;
  /** Where the names left of the plot begin, and the first row under the category names. */
  left: number; under: number;
}

/** @param lit the colour of a highlighted category (undefined = not one of them) */
export function placeTable(x: XyChart, p: TablePlot, lit: (ci: number) => string | undefined): TableMarks | undefined {
  if (!tableOf(x).length) return undefined;
  const out: TableMarks = { cells: [], rules: [], bands: [] };
  const n = x.categories.length;
  const strong = (ci: number) => { const c = lit(ci); return c ? { strong: c } : {}; };
  if (isHorizontal(x)) {
    const cols = columns(x, p.chartW);
    let left = p.x1 + valueRoom(x) + GAP;
    const start = left;
    const head = lines(cols.map((c) => c.head)) * LINE;
    for (const c of cols) {
      const figures = c.values.every(isFigure);
      const short = c.cells.every((l) => l.length <= 1) && widest(c.values) <= 1;
      const block = widest(c.cells.flat());
      const align = figures ? "right" : short ? "center" : "left";
      // figures end at one place, and that block stands under the middle of its name
      const box = figures ? { x: left, w: c.w / 2 + block / 2 } : short ? { x: left, w: c.w } : { x: left + PAD_X / 2, w: c.w - PAD_X };
      if (c.head.length) out.cells.push({ box: { ...(align === "left" ? box : { x: left, w: c.w }), y: p.yTop - 0.05 - head, h: head }, lines: c.head, align: align === "left" ? "left" : "center", head: true });
      c.cells.forEach((l, ci) => { if (l.length) out.cells.push({ box: { ...box, y: p.slotAt(ci) - (l.length * LINE) / 2, h: l.length * LINE }, lines: l, align, ...strong(ci) }); });
      left += c.w;
    }
    for (let ci = 0; ci <= n; ci++) out.rules.push({ from: { x: start, y: p.yTop + ci * p.slotW }, to: { x: left, y: p.yTop + ci * p.slotW } });
    x.categories.forEach((_, ci) => { const c = lit(ci); if (c) out.bands.push({ color: c, box: { x: p.left, y: p.slotAt(ci) - p.slotW * 0.47, w: left - p.left, h: p.slotW * 0.94 } }); });
    return out;
  }
  let y = p.under + 0.03;
  out.rules.push({ from: { x: p.left, y }, to: { x: p.x1, y } });
  for (const r of underRows(x, p.slotW)) {
    if (r.head.length) out.cells.push({ box: { x: p.left, y, w: p.x0 - p.left - 0.06, h: r.h }, lines: r.head, align: "left", head: true });
    r.cells.forEach((l, ci) => { if (l.length) out.cells.push({ box: { x: p.slotAt(ci) - p.slotW / 2 + UNDER_PAD / 2, y, w: p.slotW - UNDER_PAD, h: r.h }, lines: l, align: r.cells.some((c) => c.length > 2) ? "left" : "center", ...strong(ci) }); });
    y += r.h;
    out.rules.push({ from: { x: p.left, y }, to: { x: p.x1, y } });
  }
  x.categories.forEach((_, ci) => { const c = lit(ci); if (c) out.bands.push({ color: c, box: { x: p.slotAt(ci) - p.slotW * 0.47, y: p.yTop, w: p.slotW * 0.94, h: y - p.yTop } }); });
  return out;
}

/** What of the table the chart does not show. */
export function tableProblems(x: XyChart): string[] {
  const n = x.categories.length;
  const wrong = (x.table ?? []).flatMap((t, i) => (t.values.length === n ? [] : [`${t.name || `${i + 1} 番目`} ${t.values.length} つ`]));
  return wrong.length ? [`table（棒と並ぶ列）の値の数が、項目 ${n} つと合いません（${wrong.join(" / ")}）。項目と同じ順に、同じ数だけ書いてください`] : [];
}
