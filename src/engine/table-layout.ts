/**
 * table-layout.ts — content-proportional column widths + numeric-column detection for
 * native tables (#138). Pure logic (R2): the SOLE place this is computed (R8) — both
 * table-ooxml (PPTX export) and SlidePreview (HTML preview) consume it so column widths
 * and numeric right-align never drift between what's shown and what's exported.
 */

import { cellPlainLines, inlinePlainText } from "./md-inline";
import { estTextWidth } from "./draw-target";
import type { ColumnAlign } from "./md-table";
import { cellLines, linesIn, lowestColumns, type MeasuredCell } from "./table-columns";
import { cellNumber, cellRating, cellShares, hasRatings } from "./table-values";
import { isAnchor, tableGrid, type TableCell, type TableGrid } from "./table-merge";

const EMU_PER_INCH = 914400;

// East-Asian wide ranges (CJK ideographs, kana, hangul, fullwidth forms, …) count as 2
// display columns; everything else counts as 1. Good enough for column-weight purposes.
const WIDE_RANGES: Array<[number, number]> = [
  [0x1100, 0x115f],
  [0x2e80, 0xa4cf],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe4f],
  [0xff00, 0xff60],
  [0xffe0, 0xffe6],
];

function displayWidth(text: string): number {
  let w = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    w += WIDE_RANGES.some(([lo, hi]) => cp >= lo && cp <= hi) ? 2 : 1;
  }
  return w;
}

// A number with a unit is still a number ("1,200,000 円", "3.2 日間"). Years, months and days stay out: "2027年" is a label.
const NUMERIC_RE = /^[+\-−±△▲]?\s*[¥￥$€£]?[\d,]+(\.\d+)?\s*(?:%|％|pt|ポイント|(?:千|万|百万|億|兆)?(?:円|件|人|名|社|台|個|回|点|枚|冊|倍|店舗|拠点|部署)|時間|分|秒|日間|週間|か月|ヶ月|カ月|年間|ms|[kKMGT]?B|千|万|億)?$/;
/** "nothing here" marks: they say nothing about the column. */
const DASH_RE = /^[-−–—ー]$/;

// Cells are measured by their VISIBLE text (#395): inline markers (`**`, `` ` ``, `[…](url)` …) are
// not drawn, so they must not widen a column or break numeric detection. Markup-free → unchanged.
function isNumericCell(cell: string): boolean {
  const t = inlinePlainText(cell).trim();
  return t === "" || DASH_RE.test(t) || NUMERIC_RE.test(t);
}

/** Room a cell needs beside its text (in displayWidth columns, half an em each): an in-row bar beside a number, a
 *  drawn rating larger than its glyph. `bars` = the columns with in-row bars. (ADR-0052) */
const BAR_ROOM = 14;
const RATING_ROOM = 2;

/** How wide each line of a cell is, with the room for what is drawn beside it. */
function lineMeter(rows: string[][], bars: readonly number[] = []): (cell: TableCell) => number[] {
  const rated = hasRatings(rows);
  return (cell) => {
    const room = (cell.r > 0 && bars.includes(cell.c) && (cellNumber(cell.text) !== undefined || cellShares(cell.text)) ? BAR_ROOM : 0) +
      (rated && cellRating(cell.text)?.rest ? RATING_ROOM : 0);
    return cellPlainLines(cell.text).map((l) => displayWidth(l) + room);
  };
}
/** The width of a cell's widest line. */
const widthMeter = (rows: string[][], bars?: readonly number[]) => {
  const lines = lineMeter(rows, bars);
  return (cell: TableCell): number => Math.max(...lines(cell));
};

function colCount(rows: string[][]): number {
  return Math.max(1, ...rows.map((r) => r.length));
}

/** True when every non-empty BODY cell (header excluded) in the column looks numeric. A cell merged across
 *  columns says nothing about one column, so it is left out. */
export function computeNumericColumns(rows: string[][], header: boolean): boolean[] {
  const ncol = colCount(rows);
  const grid = tableGrid(rows, header);
  const body = grid.at.slice(grid.headerRows);
  return Array.from({ length: ncol }, (_, c) => {
    const cells = body.map((row) => (row[c].colSpan === 1 ? row[c].text : ""));
    return cells.some((cell) => NUMERIC_RE.test(inlinePlainText(cell).trim())) && cells.every(isNumericCell);
  });
}

export type CellAlign = "left" | "center" | "right";

/** How a cell's text is aligned — the export, the preview and the mark targets read this (R8): a header
 *  merged across columns is centred over them; then what the column's `:-:` says (`align`, header included, and a cell
 *  merged across columns takes its first column's); else a numeric column is right-aligned and the rest is left. */
export function cellAlign(grid: TableGrid, cell: TableCell, numeric: readonly boolean[], align: readonly ColumnAlign[] = []): CellAlign {
  if (cell.colSpan > 1 && cell.r < grid.headerRows) return "center";
  const own = align[cell.c] ?? "auto";
  if (own !== "auto") return own;
  if (cell.colSpan > 1) {
    return cell.text.trim() !== "" && isNumericCell(cell.text) ? "right" : "left";
  }
  return numeric[cell.c] ? "right" : "left";
}

// No column starves below 8% of the box width or dominates past 50% of it, regardless
// of how extreme the content-width ratio is.
const MIN_FRACTION = 0.08;
const MAX_FRACTION = 0.5;

/**
 * Content-proportional column widths in EMU, summing EXACTLY to boxWidthIn's EMU
 * equivalent (the last column absorbs the rounding remainder). Each column's weight is
 * its widest cell (CJK-aware display width, header included), clamped to
 * [MIN_FRACTION, MAX_FRACTION] of the total before the final split. A cell merged across columns
 * weighs on them together: when it is wider than their sum, they grow in proportion.
 */
function proportionalWidthsEmu(rows: string[][], boxWidthIn: number, bars?: readonly number[]): number[] {
  const ncol = colCount(rows);
  const { at } = tableGrid(rows, false);
  const width = widthMeter(rows, bars);
  const weights = Array.from({ length: ncol }, (_, c) =>
    Math.max(1, ...at.map((row) => (row[c].colSpan === 1 ? width(row[c]) : 0))),
  );
  at.forEach((row, r) => row.forEach((cell, c) => {
    if (cell.colSpan === 1 || !isAnchor(cell, r, c)) return;
    const sum = weights.slice(c, c + cell.colSpan).reduce((a, b) => a + b, 0);
    const grow = width(cell) / sum;
    if (grow > 1) for (let x = c; x < c + cell.colSpan; x++) weights[x] *= grow;
  }));
  const total = weights.reduce((a, b) => a + b, 0);
  const clamped = weights.map((w) => Math.min(MAX_FRACTION, Math.max(MIN_FRACTION, w / total)));
  const clampedTotal = clamped.reduce((a, b) => a + b, 0);

  const boxWidthEmu = Math.round(boxWidthIn * EMU_PER_INCH);
  const widths = clamped.map((f) => Math.round((f / clampedTotal) * boxWidthEmu));
  widths[widths.length - 1] += boxWidthEmu - widths.reduce((a, b) => a + b, 0);
  return widths;
}

/** Do the columns still hold every label and number whole at `pt`? */
function lowestAt(rows: string[][], box: TableBox, pt: number): boolean {
  const cells = measuredCells(rows, box.bars);
  const inner = innerEm(computeColumnWidthsEmu(rows, box.w, box.bars, pt), pt);
  return cells.every((c) => c.colSpan > 1 || c.word <= inner[c.col] + 1e-6);
}

const LABEL_EM = 6; // a cell this short is a label ("情報システム"): broken in two it reads as two items
const ROW_LABEL_EM = 10; // the first column names the rows, so it holds longer names whole
/** Some apps put a gap between digits and Japanese letters, and "3 月" then breaks after the 3. */
const DIGIT_EDGE = /(?<=[!-~])(?=[^ -~])|(?<=[^ -~])(?=[!-~])/g;
const DIGIT_GAP_EM = 0.25;
const LONG_EM = 14; // a cell longer than this is a sentence, which may take a second line
const PROSE_EM = 8; // the narrowest column a sentence is still easy to read in

/** The cells as table-columns measures them, line by line. `em` of a Latin letter is half a full-width one, like displayWidth. */
function measuredCells(rows: string[][], bars?: readonly number[]): MeasuredCell[] {
  const drawnRoom = lineMeter(rows, bars);
  return tableGrid(rows, false).at.flatMap((row, r) => row.flatMap((cell, c) => {
    if (!isAnchor(cell, r, c)) return [];
    const texts = cellPlainLines(cell.text), room = drawnRoom(cell).map((w, i) => (w - displayWidth(texts[i])) / 2); // of a bar or a rating
    const whole = isNumericCell(cell.text), label = c === 0 ? ROW_LABEL_EM : LABEL_EM;
    const lines = texts.map((raw, i) => {
      const text = raw.trim();
      const em = displayWidth(text) / 2 + (text.match(DIGIT_EDGE) ?? []).length * DIGIT_GAP_EM + room[i];
      const longest = Math.max(0, ...(text.match(/[\x21-\x7e]+/g) ?? []).map((w) => w.length / 2));
      return { em, word: whole || em <= label ? em : Math.max(longest, Math.min(em, r === 0 ? LABEL_EM : PROSE_EM)) };
    });
    return [{ row: r, col: c, colSpan: cell.colSpan, rowSpan: cell.rowSpan, em: Math.max(...lines.map((l) => l.em)), word: Math.max(...lines.map((l) => l.word)), lines: lines.map((l) => l.em) }];
  }));
}

/** The width (em at `fontPt`) of each column's text. */
const innerEm = (widthsEmu: readonly number[], fontPt: number) =>
  widthsEmu.map((w) => ((w - 2 * TABLE_CELL.marLREmu) / EMU_PER_INCH) * (PT_PER_INCH / fontPt));

/** Does a short label or a number wrap when the table is `box` wide, its text measured `margin` times as long? */
export function tableBreaksLabels(rows: string[][], box: Pick<TableBox, "w" | "bars">, fontPt: number, margin = 1): boolean {
  const inner = innerEm(computeColumnWidthsEmu(rows, box.w, box.bars, fontPt), fontPt);
  return measuredCells(rows, box.bars).some((c) => c.colSpan === 1 && c.word >= c.em && linesIn(c.em * margin, inner[c.col]) > 1);
}

/** Columns of numbers get one width, so a column of short ones ("差") does not look squeezed between the others — as long
 *  as every cell in them stays on one line, or the tightest cell gets no tighter than it was. */
function evenNumberColumns(rows: string[][], widths: number[], cells: readonly MeasuredCell[], fontPt: number): number[] {
  const numeric = computeNumericColumns(rows, true).flatMap((n, c) => (n ? [c] : []));
  if (numeric.length < 2) return widths;
  if (Math.max(...numeric.map((c) => widths[c])) - Math.min(...numeric.map((c) => widths[c])) <= numeric.length) return widths; // equal but for rounding
  const total = numeric.reduce((s, c) => s + widths[c], 0);
  const each = Math.floor(total / numeric.length);
  const own = cells.filter((c) => c.colSpan === 1 && numeric.includes(c.col) && c.em > 0);
  const now = innerEm(widths, fontPt);
  const slack = (room: (col: number) => number) => Math.min(...own.map((c) => room(c.col) / c.em));
  const evened = slack(() => innerEm([each], fontPt)[0]);
  if (evened < WRAP_MARGIN && evened < slack((c) => now[c])) return widths;
  return widths.map((w, c) => (!numeric.includes(c) ? w : c === numeric[0] ? total - each * (numeric.length - 1) : each));
}

/**
 * The column widths (EMU, summing to the box) a table is drawn with at `fontPt`. While every cell fits on one line in the
 * content-proportional widths, those are used. A table with wrapped text gets the widths that make it lowest
 * (table-columns), so sentences share the room and short labels stay whole.
 */
export function computeColumnWidthsEmu(rows: string[][], boxWidthIn: number, bars?: readonly number[], fontPt: number = TABLE_CELL.fontPt): number[] {
  const plain = proportionalWidthsEmu(rows, boxWidthIn, bars);
  const cells = measuredCells(rows, bars);
  const inner = innerEm(plain, fontPt);
  const padEm = ((2 * TABLE_CELL.marLREmu) / EMU_PER_INCH) * (PT_PER_INCH / fontPt);
  const need = (c: MeasuredCell) => (c.word >= c.em ? c.em * WRAP_MARGIN : c.em); // a label or a number that only just fits may break in another font
  const wraps = cells.some((c) => linesIn(need(c), sum(inner.slice(c.col, c.col + c.colSpan)) + (c.colSpan - 1) * padEm) > 1);
  const lowest = wraps ? lowestColumns(cells, plain.length, sum(inner), padEm) : undefined;
  if (!lowest) return evenNumberColumns(rows, plain, cells, fontPt);
  const widths = lowest.map((em) => Math.round((em + padEm) * (fontPt / PT_PER_INCH) * EMU_PER_INCH));
  widths[widths.length - 1] += sum(plain) - sum(widths);
  return evenNumberColumns(rows, widths, cells, fontPt);
}

/** Each row's height (EMU) in a table `boxHeightIn` tall whose rows all fit an even share of it: the box split evenly
 *  (tableFit says when that is so). */
export function tableRowFloorEmu(rows: readonly unknown[], boxHeightIn: number): number {
  return Math.round(Math.round(boxHeightIn * EMU_PER_INCH) / Math.max(1, rows.length));
}

/** A table's box (inches). `fontSize` = the placeholder's body size (pt), the largest a roomy table's text may get;
 *  without it the table keeps the base size and fills its box. */
export interface TableBox { w: number; h: number; fontSize?: number; /** The columns with in-row bars (table-visuals.barColumns). */ bars?: readonly number[] }

/** The text size and row floor a table is drawn with. The export, the preview and the mark targets read this (R8). */
export interface TableFit { fontPt: number; floorEmu: number; roomy: boolean }

const ROOMY = 0.9; // the text at the base size leaves at least a tenth of the box free
const ROW_LINES = 2.5; // a roomy table's one-line row is at most this many lines tall, plus the cell margins
const PROSE_LINES = 3; // a sentence in a cell of an enlarged table takes at most this many lines
const PROSE_MAX_PT = 14; // larger than this, a table of sentences reads as body text
const PROSE_FILL = 0.72; // and it fills at most this much of the box, because a sentence may wrap once more than estimated
export const WRAP_MARGIN = 1.1; // the width estimate may be this much short before a one-line cell would wrap

/**
 * #949: a table with room to spare gets larger text (up to the body size, never below TABLE_CELL.fontPt), as long as
 * the estimated text still fits the box and no cell that was one line starts to wrap. Rows then share the box evenly
 * up to ROW_LINES, so a short table sits at the top of its box instead of stretching. A table that fills its box
 * keeps the base size and shares the whole box.
 *
 * #956: rows whose text needs more than an even share take it first and the rest share what is left, so a table whose
 * text fits its box (tableOverflow, table-fit.ts) is drawn inside it.
 */
export function tableFit(rows: string[][], box: TableBox): TableFit {
  const baseNeed = estimateTableRowHeightsIn(rows, box.w, 0, TABLE_CELL.fontPt, box.bars);
  const even = tableRowFloorEmu(rows, box.h);
  const floorEmu = Math.max(...baseNeed) * EMU_PER_INCH <= even ? even : Math.floor(evenFloor(baseNeed, box.h) * EMU_PER_INCH);
  const base: TableFit = { fontPt: TABLE_CELL.fontPt, floorEmu, roomy: false };
  const fits = (pt: number) => sum(estimateTableRowHeightsIn(rows, box.w, 0, pt, box.bars)) <= box.h * ROOMY;
  if (!box.fontSize || !fits(base.fontPt)) return base;

  const widths = computeColumnWidthsEmu(rows, box.w, box.bars);
  // A table of sentences wraps anyway, so its sentences may take another line to be read at a larger size; labels and
  // numbers never do (their columns are at least that wide, table-columns).
  const sentences = measuredCells(rows, box.bars).filter((c) => c.em > LABEL_EM);
  const prose = baseNeed.some((h) => h > TABLE_LINE_IN(base.fontPt) + 1e-6) || sentences.some((c) => c.em > LONG_EM);
  const width = widthMeter(rows, box.bars);
  const oneLiners = tableGrid(rows, false).at.flat().flatMap((cell) => {
    const em = width(cell) / 2;
    const innerPt = cellInnerIn(widths, cell) * PT_PER_INCH;
    return em * base.fontPt <= innerPt ? [{ em, innerPt }] : [];
  });
  const maxLines = (pt: number) => {
    const inner = innerEm(computeColumnWidthsEmu(rows, box.w, box.bars, pt), pt);
    return Math.max(...sentences.map((c) => cellLines(c, sum(inner.slice(c.col, c.col + c.colSpan)))));
  };
  const keepsLines = (pt: number) => (prose && lowestAt(rows, box, pt)
    ? pt <= PROSE_MAX_PT && sum(estimateTableRowHeightsIn(rows, box.w, 0, pt, box.bars)) <= box.h * PROSE_FILL && maxLines(pt) <= Math.max(PROSE_LINES, maxLines(base.fontPt)) && !tableBreaksLabels(rows, box, pt)
    : oneLiners.every((c) => c.em * pt * WRAP_MARGIN <= c.innerPt));
  let fontPt: number = base.fontPt;
  while (fontPt + 1 <= box.fontSize && fits(fontPt + 1) && keepsLines(fontPt + 1)) fontPt++;

  const cap = (ROW_LINES * fontPt * LINE_SPACING) / PT_PER_INCH + 2 * TABLE_CELL_IN.padTB;
  const need = estimateTableRowHeightsIn(rows, box.w, 0, fontPt, box.bars);
  return { fontPt, floorEmu: Math.round(Math.min(cap, evenFloor(need, box.h)) * EMU_PER_INCH), roomy: true };
}

/** The tallest floor that keeps the rows inside `total`: rows whose text needs more take it, the rest share evenly. */
function evenFloor(need: number[], total: number): number {
  let left = total;
  let n = need.length;
  for (const h of [...need].sort((a, b) => b - a)) {
    if (h <= left / n) break;
    left -= h;
    n--;
  }
  return n > 0 ? left / n : 0;
}

const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

/** The row heights (EMU) both table-ooxml (<a:tr h>) and the preview (<tr> height) write (R8): the floor, or the
 *  estimated text height where that is more. They are written out rather than left to grow, so the rows add up to the
 *  box, and so a long text merged down rows gets its space in the same row in PowerPoint and in a browser. */
export function tableRowHeightsEmu(rows: string[][], box: TableBox, fit: TableFit = tableFit(rows, box)): number[] {
  return estimateTableRowHeightsIn(rows, box.w, fit.floorEmu / EMU_PER_INCH, fit.fontPt, box.bars).map((h) => Math.round(h * EMU_PER_INCH));
}

/** The height (inches) of a row of one line at `pt`. */
const TABLE_LINE_IN = (pt: number) => (pt * LINE_SPACING) / PT_PER_INCH + (2 * TABLE_CELL.marTBEmu) / EMU_PER_INCH;

/** A native table cell's text metrics — the base font size (tableFit may enlarge it) and cell margins table-ooxml WRITES, and the
 *  overflow estimate below READS (#436, R8: one definition, so the estimate can't drift from export). */
export const TABLE_CELL = { fontPt: 11, marLREmu: 91440, marTBEmu: 45720 } as const;

// PowerPoint's single line spacing ≈ 1.2 × the font size; one displayWidth column ≈ half an em.
const LINE_SPACING = 1.2;
const PT_PER_INCH = 72;

/** TABLE_CELL's margins in INCHES plus the line spacing the row-height estimate assumes — the
 *  preview derives its td padding / line-height from these (#443, R8: same numbers table-ooxml
 *  writes in EMU, so a table row is the same height on screen and in the export's estimate). */
export const TABLE_CELL_IN = {
  padLR: TABLE_CELL.marLREmu / EMU_PER_INCH,
  padTB: TABLE_CELL.marTBEmu / EMU_PER_INCH,
  lineSpacing: LINE_SPACING,
} as const;

/** A row with a drawn rating or bar is at least this many lines tall. */
const DRAWN_LINES = 1.4;

/** The width (inches) a cell's text wraps in: its columns less the side margins. */
const cellInnerIn = (widthsEmu: number[], cell: TableCell): number =>
  (sum(widthsEmu.slice(cell.c, cell.c + cell.colSpan)) - 2 * TABLE_CELL.marLREmu) / EMU_PER_INCH;

/**
 * #436: each row's ESTIMATED rendered height (inches) in a table `boxWidthIn` wide. PowerPoint grows a
 * row to fit its text (table-ooxml's nominal `box.h / rows` is only a floor), so the real height is the
 * tallest cell's wrapped line count × line height + the top/bottom cell margins. Wrapping reuses the
 * SAME column widths the export assigns (computeColumnWidthsEmu) and the SAME CJK-aware displayWidth
 * on the VISIBLE text (R8 — no second width calculation). An estimate, not a layout: glyph widths are
 * averaged (CJK = 1 em, else ½ em) and word-boundary wrapping is ignored. A cell merged across columns
 * wraps in their combined width; one merged down rows adds what its rows lack to the last of them.
 * `floorIn` = the least height of a row (0 = text only). Pure (R2).
 */
export function estimateTableRowHeightsIn(rows: string[][], boxWidthIn: number, floorIn = 0, fontPt: number = TABLE_CELL.fontPt, bars?: readonly number[]): number[] {
  const widths = computeColumnWidthsEmu(rows, boxWidthIn, bars, fontPt);
  const lines = lineMeter(rows, bars);
  const rated = hasRatings(rows);
  const colPt = fontPt / 2;
  const lineIn = (fontPt * LINE_SPACING) / PT_PER_INCH;
  const padIn = (2 * TABLE_CELL.marTBEmu) / EMU_PER_INCH;
  const { at } = tableGrid(rows, false);
  const need = (cell: TableCell): number => {
    const perLine = Math.max(1, Math.floor((cellInnerIn(widths, cell) * PT_PER_INCH) / colPt));
    // What is drawn over a cell sits where the row is expected: a little slack keeps it there when a font is taller.
    const drawn = (rated && cellRating(cell.text)) || bars?.includes(cell.c) ? DRAWN_LINES : 1;
    return Math.max(drawn, sum(lines(cell).map((w) => Math.max(1, Math.ceil(w / perLine))))) * lineIn + padIn;
  };
  const heights = at.map((row) => Math.max(floorIn, lineIn + padIn, ...row.filter((cell) => cell.rowSpan === 1).map(need)));
  at.forEach((row, r) => row.forEach((cell, c) => {
    if (cell.rowSpan === 1 || cell.c !== c || cell.r + cell.rowSpan - 1 !== r) return; // at its last row
    const have = heights.slice(cell.r, r + 1).reduce((a, b) => a + b, 0);
    heights[r] += Math.max(0, need(cell) - have);
  }));
  return heights;
}

/**
 * #858: each cell's rect (inches) of a table drawn in `box` — columns from computeColumnWidthsEmu (what
 * table-ooxml writes as <a:gridCol>), rows at their floor (tableFit, <a:tr h>) grown to the row's
 * estimated text height (estimateTableRowHeightsIn — PowerPoint and the browser grow a row the same way).
 * The SAME numbers the export and the preview lay the table out with (R8). rects[r][c], 0-based; every
 * position of a merged cell has the whole merged rect. Pure.
 */
export function tableCellRects(rows: string[][], box: TableBox & { x: number; y: number }): { x: number; y: number; w: number; h: number }[][] {
  const fit = tableFit(rows, box);
  const widths = computeColumnWidthsEmu(rows, box.w, box.bars, fit.fontPt).map((e) => e / EMU_PER_INCH);
  const heights = estimateTableRowHeightsIn(rows, box.w, fit.floorEmu / EMU_PER_INCH, fit.fontPt, box.bars);
  const xs = widths.map((_, c) => box.x + widths.slice(0, c).reduce((a, b) => a + b, 0));
  const ys = heights.map((_, r) => box.y + heights.slice(0, r).reduce((a, b) => a + b, 0));
  const sum = (list: number[], from: number, n: number) => list.slice(from, from + n).reduce((a, b) => a + b, 0);
  return tableGrid(rows, false).at.map((row) => row.map((cell) => ({
    x: xs[cell.c], y: ys[cell.r], w: sum(widths, cell.c, cell.colSpan), h: sum(heights, cell.r, cell.rowSpan),
  })));
}

/** The width (inches) kept for the numbers of a column with in-row bars: its widest one, with some slack so that no
 *  font wraps it (a % is nearly twice as wide as a digit). The bars start right of it. */
export function numberZoneIn(rows: string[][], col: number, fontPt: number): number {
  const texts = rows.slice(1).map((r) => r[col] ?? "").filter((t) => cellNumber(t) !== undefined);
  const wide = (t: string) => (t.match(/[%+±]/g)?.length ?? 0) * 0.35 * fontPt;
  return (Math.max(0, ...texts.map(inlinePlainText).map((t) => estTextWidth(t.trim(), fontPt) + wide(t))) * WRAP_MARGIN + 0.3 * fontPt) / PT_PER_INCH;
}

/**
 * #858: where each cell's TEXT sits inside its rect (tableCellRects): the cell's inner box (TABLE_CELL
 * margins), as wide as the visible text at the drawn size (estTextWidth, capped at the inner width),
 * one line high per estimated line, aligned like the export (cellAlign) and
 * vertically centred (tcPr anchor="ctr"). An empty cell gets a zero-width box. rects[r][c], 0-based. Pure.
 */
export function tableCellTextRects(rows: string[][], header: boolean, box: TableBox & { x: number; y: number }, columnAlign?: readonly ColumnAlign[]): { x: number; y: number; w: number; h: number }[][] {
  const numeric = computeNumericColumns(rows, header);
  const grid = tableGrid(rows, header);
  const { fontPt } = tableFit(rows, box);
  const lineIn = (fontPt * LINE_SPACING) / PT_PER_INCH;
  return tableCellRects(rows, box).map((row, r) => row.map((cell, c) => {
    const innerW = Math.max(0, cell.w - 2 * TABLE_CELL_IN.padLR);
    const widths = cellPlainLines(grid.at[r][c].text).map((l) => estTextWidth(l.trim(), fontPt) / PT_PER_INCH);
    const textW = Math.max(...widths);
    const w = Math.min(textW, innerW);
    const lines = innerW > 0 ? sum(widths.map((x) => Math.max(1, Math.ceil(x / innerW)))) : 1;
    const h = Math.min(cell.h - 2 * TABLE_CELL_IN.padTB, lines * lineIn);
    const align = cellAlign(grid, grid.at[r][c], numeric, columnAlign);
    const x = r > 0 && box.bars?.includes(c) && cellNumber(grid.at[r][c].text) !== undefined ? cell.x + TABLE_CELL_IN.padLR + Math.max(0, numberZoneIn(rows, c, fontPt) - w)
      : align === "right" ? cell.x + cell.w - TABLE_CELL_IN.padLR - w
      : align === "center" ? cell.x + (cell.w - w) / 2 : cell.x + TABLE_CELL_IN.padLR;
    return { x, y: cell.y + (cell.h - h) / 2, w, h };
  }));
}
