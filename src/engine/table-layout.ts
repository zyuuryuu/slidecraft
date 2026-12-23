/**
 * table-layout.ts — content-proportional column widths + numeric-column detection for
 * native tables (#138). Pure logic (R2): the SOLE place this is computed (R8) — both
 * table-ooxml (PPTX export) and SlidePreview (HTML preview) consume it so column widths
 * and numeric right-align never drift between what's shown and what's exported.
 */

import { inlinePlainText } from "./md-inline";
import { estTextWidth } from "./draw-target";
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

const NUMERIC_RE = /^[+-]?[¥$€£]?[\d,]+(\.\d+)?%?$/;

// Cells are measured by their VISIBLE text (#395): inline markers (`**`, `` ` ``, `[…](url)` …) are
// not drawn, so they must not widen a column or break numeric detection. Markup-free → unchanged.
function isNumericCell(cell: string): boolean {
  const t = inlinePlainText(cell).trim();
  return t === "" || NUMERIC_RE.test(t);
}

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
    return cells.some((cell) => cell.trim() !== "") && cells.every(isNumericCell);
  });
}

export type CellAlign = "left" | "center" | "right";

/** How a cell's text is aligned — the export, the preview and the mark targets read this (R8): a header
 *  merged across columns is centred over them, a numeric column is right-aligned, the rest is left. */
export function cellAlign(grid: TableGrid, cell: TableCell, numeric: readonly boolean[]): CellAlign {
  if (cell.colSpan > 1) {
    if (cell.r < grid.headerRows) return "center";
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
export function computeColumnWidthsEmu(rows: string[][], boxWidthIn: number): number[] {
  const ncol = colCount(rows);
  const { at } = tableGrid(rows, false);
  const width = (cell: TableCell) => displayWidth(inlinePlainText(cell.text));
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

/** Each row's height FLOOR (EMU) in a table `boxHeightIn` tall: the box split evenly. table-ooxml writes it
 *  as `<a:tr h>` (PowerPoint grows a row past it to fit its text) and the preview sets it as each <tr>'s
 *  height (the browser grows it the same way) — one value, so the table fills its box in both (R8). */
export function tableRowFloorEmu(rows: readonly unknown[], boxHeightIn: number): number {
  return Math.round(Math.round(boxHeightIn * EMU_PER_INCH) / Math.max(1, rows.length));
}

/** The row heights (EMU) both table-ooxml (<a:tr h>) and the preview (<tr> height) write (R8): the floor for
 *  every row. With a cell merged DOWN rows, the estimated heights instead: which of its rows grows to fit a
 *  long merged text differs between PowerPoint and a browser, so the space is given explicitly. */
export function tableRowHeightsEmu(rows: string[][], box: { w: number; h: number }): number[] {
  const floor = tableRowFloorEmu(rows, box.h);
  if (!tableGrid(rows, false).rowMerged) return rows.map(() => floor);
  return estimateTableRowHeightsIn(rows, box.w, floor / EMU_PER_INCH).map((h) => Math.round(h * EMU_PER_INCH));
}

/** A native table cell's text metrics — the font size and cell margins table-ooxml WRITES, and the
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

/**
 * #436: each row's ESTIMATED rendered height (inches) in a table `boxWidthIn` wide. PowerPoint grows a
 * row to fit its text (table-ooxml's nominal `box.h / rows` is only a floor), so the real height is the
 * tallest cell's wrapped line count × line height + the top/bottom cell margins. Wrapping reuses the
 * SAME column widths the export assigns (computeColumnWidthsEmu) and the SAME CJK-aware displayWidth
 * on the VISIBLE text (R8 — no second width calculation). An estimate, not a layout: glyph widths are
 * averaged (CJK = 1 em, else ½ em) and word-boundary wrapping is ignored. A cell merged across columns
 * wraps in their combined width; one merged down rows adds what its rows lack to the last of them.
 * `floorIn` = the least height of a row (tableRowFloorEmu; 0 = text only). Pure (R2).
 */
export function estimateTableRowHeightsIn(rows: string[][], boxWidthIn: number, floorIn = 0): number[] {
  const widths = computeColumnWidthsEmu(rows, boxWidthIn);
  const colPt = TABLE_CELL.fontPt / 2;
  const lineIn = (TABLE_CELL.fontPt * LINE_SPACING) / PT_PER_INCH;
  const padIn = (2 * TABLE_CELL.marTBEmu) / EMU_PER_INCH;
  const { at } = tableGrid(rows, false);
  const need = (cell: TableCell): number => {
    const w = widths.slice(cell.c, cell.c + cell.colSpan).reduce((a, b) => a + b, 0);
    const perLine = Math.max(1, Math.floor((((w - 2 * TABLE_CELL.marLREmu) / EMU_PER_INCH) * PT_PER_INCH) / colPt));
    return Math.max(1, Math.ceil(displayWidth(inlinePlainText(cell.text)) / perLine)) * lineIn + padIn;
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
 * table-ooxml writes as <a:gridCol>), rows at their floor (tableRowFloorEmu, <a:tr h>) grown to the row's
 * estimated text height (estimateTableRowHeightsIn — PowerPoint and the browser grow a row the same way).
 * The SAME numbers the export and the preview lay the table out with (R8). rects[r][c], 0-based; every
 * position of a merged cell has the whole merged rect. Pure.
 */
export function tableCellRects(rows: string[][], box: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number }[][] {
  const widths = computeColumnWidthsEmu(rows, box.w).map((e) => e / EMU_PER_INCH);
  const floor = tableRowFloorEmu(rows, box.h) / EMU_PER_INCH;
  const heights = estimateTableRowHeightsIn(rows, box.w, floor);
  const xs = widths.map((_, c) => box.x + widths.slice(0, c).reduce((a, b) => a + b, 0));
  const ys = heights.map((_, r) => box.y + heights.slice(0, r).reduce((a, b) => a + b, 0));
  const sum = (list: number[], from: number, n: number) => list.slice(from, from + n).reduce((a, b) => a + b, 0);
  return tableGrid(rows, false).at.map((row) => row.map((cell) => ({
    x: xs[cell.c], y: ys[cell.r], w: sum(widths, cell.c, cell.colSpan), h: sum(heights, cell.r, cell.rowSpan),
  })));
}

/**
 * #858: where each cell's TEXT sits inside its rect (tableCellRects): the cell's inner box (TABLE_CELL
 * margins), as wide as the visible text at TABLE_CELL.fontPt (estTextWidth, capped at the inner width),
 * one line high per estimated line, aligned like the export (cellAlign) and
 * vertically centred (tcPr anchor="ctr"). An empty cell gets a zero-width box. rects[r][c], 0-based. Pure.
 */
export function tableCellTextRects(rows: string[][], header: boolean, box: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number }[][] {
  const numeric = computeNumericColumns(rows, header);
  const grid = tableGrid(rows, header);
  const lineIn = (TABLE_CELL.fontPt * LINE_SPACING) / PT_PER_INCH;
  return tableCellRects(rows, box).map((row, r) => row.map((cell, c) => {
    const innerW = Math.max(0, cell.w - 2 * TABLE_CELL_IN.padLR);
    const textW = estTextWidth(inlinePlainText(grid.at[r][c].text).trim(), TABLE_CELL.fontPt) / PT_PER_INCH;
    const w = Math.min(textW, innerW);
    const lines = innerW > 0 ? Math.max(1, Math.ceil(textW / innerW)) : 1;
    const h = Math.min(cell.h - 2 * TABLE_CELL_IN.padTB, lines * lineIn);
    const align = cellAlign(grid, grid.at[r][c], numeric);
    const x = align === "right" ? cell.x + cell.w - TABLE_CELL_IN.padLR - w
      : align === "center" ? cell.x + (cell.w - w) / 2 : cell.x + TABLE_CELL_IN.padLR;
    return { x, y: cell.y + (cell.h - h) / 2, w, h };
  }));
}
