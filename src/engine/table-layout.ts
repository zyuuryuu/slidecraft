/**
 * table-layout.ts — content-proportional column widths + numeric-column detection for
 * native tables (#138). Pure logic (R2): the SOLE place this is computed (R8) — both
 * table-ooxml (PPTX export) and SlidePreview (HTML preview) consume it so column widths
 * and numeric right-align never drift between what's shown and what's exported.
 */

import { inlinePlainText } from "./md-inline";
import { estTextWidth } from "./draw-target";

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

/** True when every non-empty BODY cell (header excluded) in the column looks numeric. */
export function computeNumericColumns(rows: string[][], header: boolean): boolean[] {
  const ncol = colCount(rows);
  const body = header ? rows.slice(1) : rows;
  return Array.from({ length: ncol }, (_, c) => {
    const cells = body.map((r) => r[c] ?? "");
    return cells.some((cell) => cell.trim() !== "") && cells.every(isNumericCell);
  });
}

// No column starves below 8% of the box width or dominates past 50% of it, regardless
// of how extreme the content-width ratio is.
const MIN_FRACTION = 0.08;
const MAX_FRACTION = 0.5;

/**
 * Content-proportional column widths in EMU, summing EXACTLY to boxWidthIn's EMU
 * equivalent (the last column absorbs the rounding remainder). Each column's weight is
 * its widest cell (CJK-aware display width, header included), clamped to
 * [MIN_FRACTION, MAX_FRACTION] of the total before the final split.
 */
export function computeColumnWidthsEmu(rows: string[][], boxWidthIn: number): number[] {
  const ncol = colCount(rows);
  const weights = Array.from({ length: ncol }, (_, c) =>
    Math.max(1, ...rows.map((r) => displayWidth(inlinePlainText(r[c] ?? "")))),
  );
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
 * averaged (CJK = 1 em, else ½ em) and word-boundary wrapping is ignored. Pure (R2).
 */
export function estimateTableRowHeightsIn(rows: string[][], boxWidthIn: number): number[] {
  const widths = computeColumnWidthsEmu(rows, boxWidthIn);
  const colPt = TABLE_CELL.fontPt / 2;
  const lineIn = (TABLE_CELL.fontPt * LINE_SPACING) / PT_PER_INCH;
  const padIn = (2 * TABLE_CELL.marTBEmu) / EMU_PER_INCH;
  const perLine = widths.map((w) => Math.max(1, Math.floor((((w - 2 * TABLE_CELL.marLREmu) / EMU_PER_INCH) * PT_PER_INCH) / colPt)));
  return rows.map((r) => {
    const lines = perLine.map((cap, c) => Math.max(1, Math.ceil(displayWidth(inlinePlainText(r[c] ?? "")) / cap)));
    return Math.max(1, ...lines) * lineIn + padIn;
  });
}

/**
 * #858: each cell's rect (inches) of a table drawn in `box` — columns from computeColumnWidthsEmu (what
 * table-ooxml writes as <a:gridCol>), rows at their floor (tableRowFloorEmu, <a:tr h>) grown to the row's
 * estimated text height (estimateTableRowHeightsIn — PowerPoint and the browser grow a row the same way).
 * The SAME numbers the export and the preview lay the table out with (R8). rects[r][c], 0-based. Pure.
 */
export function tableCellRects(rows: string[][], box: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number }[][] {
  const widths = computeColumnWidthsEmu(rows, box.w).map((e) => e / EMU_PER_INCH);
  const floor = tableRowFloorEmu(rows, box.h) / EMU_PER_INCH;
  const heights = estimateTableRowHeightsIn(rows, box.w).map((h) => Math.max(floor, h));
  const xs = widths.map((_, c) => box.x + widths.slice(0, c).reduce((a, b) => a + b, 0));
  let y = box.y;
  return heights.map((h) => {
    const row = widths.map((w, c) => ({ x: xs[c], y, w, h }));
    y += h;
    return row;
  });
}

/**
 * #858: where each cell's TEXT sits inside its rect (tableCellRects): the cell's inner box (TABLE_CELL
 * margins), as wide as the visible text at TABLE_CELL.fontPt (estTextWidth, capped at the inner width),
 * one line high per estimated line, left- or right-aligned like the export (computeNumericColumns) and
 * vertically centred (tcPr anchor="ctr"). An empty cell gets a zero-width box. rects[r][c], 0-based. Pure.
 */
export function tableCellTextRects(rows: string[][], header: boolean, box: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number }[][] {
  const numeric = computeNumericColumns(rows, header);
  const lineIn = (TABLE_CELL.fontPt * LINE_SPACING) / PT_PER_INCH;
  return tableCellRects(rows, box).map((row, r) => row.map((cell, c) => {
    const innerW = Math.max(0, cell.w - 2 * TABLE_CELL_IN.padLR);
    const textW = estTextWidth(inlinePlainText(rows[r][c] ?? "").trim(), TABLE_CELL.fontPt) / PT_PER_INCH;
    const w = Math.min(textW, innerW);
    const lines = innerW > 0 ? Math.max(1, Math.ceil(textW / innerW)) : 1;
    const h = Math.min(cell.h - 2 * TABLE_CELL_IN.padTB, lines * lineIn);
    const x = numeric[c] ? cell.x + cell.w - TABLE_CELL_IN.padLR - w : cell.x + TABLE_CELL_IN.padLR;
    return { x, y: cell.y + (cell.h - h) / 2, w, h };
  }));
}
