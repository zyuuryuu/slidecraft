/**
 * table-fit.ts — the ONE "does this table fit this box" judgment (#436 → #444). Pure (R2).
 *
 * Read by deck-diagnostics (the `table-overflow` warn, #436) AND by the auto layout pick
 * (template-catalog.pickLayout demotes a layout whose box the table overflows, #444) — one definition,
 * so the pick can never choose a box the warn would then flag as "fits", or vice versa (R8).
 * `bars` = the columns with in-row bars, which need more width (table-visuals.barColumns).
 * The row-height estimate itself is table-layout's estimateTableRowHeightsIn (no second estimate).
 */
import { estimateTableRowHeightsIn, TABLE_CELL, tableBreaksLabels, tableFit, WRAP_MARGIN, type TableBox } from "./table-layout";

/** The table's estimated rendered height vs a box — undefined when it fits. `fit` = how many leading
 *  rows the estimate fits in the box (header included). */
export function tableOverflow(rows: string[][], box: { w: number; h: number }, bars?: readonly number[]): { fit: number } | undefined {
  const heights = estimateTableRowHeightsIn(rows, box.w, 0, TABLE_CELL.fontPt, bars);
  if (heights.reduce((a, b) => a + b, 0) <= box.h) return undefined;
  let used = 0;
  const fit = heights.findIndex((h) => (used += h) > box.h);
  return { fit };
}

/** How well the table reads in `box`: taller than it, the text size it is drawn at, a short label or a number broken in two (`tight`: or close to it). */
export function tableReadability(rows: string[][], box: TableBox): { over: boolean; fontPt: number; broken: boolean; tight: boolean } {
  const { fontPt } = tableFit(rows, box);
  return { over: !!tableOverflow(rows, box, box.bars), fontPt, broken: tableBreaksLabels(rows, box, fontPt), tight: tableBreaksLabels(rows, box, fontPt, WRAP_MARGIN) };
}
