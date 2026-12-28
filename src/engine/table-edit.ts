/**
 * table-edit.ts — #989: the slide form's edits of one table: a cell's text, adding / deleting rows and
 * columns, undoing a merge. Every edit returns the whole TableBlock with its merged cells (table-merge) still
 * the same cells, its marks and highlights still on theirs (followMarks / followHighlights) and each column its alignment, or why it cannot be made. The cell text goes through
 * the AI's own setCell (chart-edit-ops), so there is one rule for what a cell may hold (R8).
 * Rows / columns are 0-based, row 0 = the header. Pure (R2).
 */
import type { TableBlock, TableHighlight } from "./slide-schema";
import { applyDataEditOps } from "./chart-edit-ops";
import { isSeparatorCells, type ColumnAlign } from "./md-table";
import { isAnchor, tableGrid, MERGE_LEFT, MERGE_UP } from "./table-merge";
import { followHighlights } from "./table-highlight";
import { cellRating } from "./table-values";
import { followMarks, type CellRange } from "./table-marks";

/** dashes = a row of only `-` cells reads back as the table's separator line; header = the header row stays;
 *  last = a table keeps a column and a row under its header. */
export type TableRefusal = "dashes" | "header" | "last";
export type TableEdit = { table: TableBlock } | { refused: TableRefusal };

/** The table with every row as wide as the widest. */
function squared(rows: readonly string[][]): string[][] {
  const n = Math.max(1, ...rows.map((r) => r.length));
  return rows.map((r) => Array.from({ length: n }, (_, c) => r[c] ?? ""));
}

/** `row` with `drop` cells from `at` replaced by `add`. */
const spliced = <T,>(row: readonly T[], at: number, drop: number, ...add: T[]): T[] => [...row.slice(0, at), ...add, ...row.slice(at + drop)];

/** The table with these column alignments (all auto = none written). */
function withAlign(t: TableBlock, align: ColumnAlign[]): TableBlock {
  const out = { ...t };
  if (align.some((a) => a !== "auto")) out.align = align;
  else delete out.align;
  return out;
}

/** Every column's alignment, spelled out. */
export const columnAligns = (t: TableBlock): ColumnAlign[] =>
  Array.from({ length: Math.max(1, ...t.rows.map((r) => r.length)) }, (_, c) => t.align?.[c] ?? "auto");

/** Align columns first..last. */
export const alignTableColumns = (t: TableBlock, first: number, last: number, to: ColumnAlign): TableBlock =>
  withAlign(t, columnAligns(t).map((a, c) => (c >= first && c <= last ? to : a)));

/** The table with exactly these highlights. */
export function withHighlights(t: TableBlock, highlights: readonly TableHighlight[]): TableBlock {
  const out = { ...t };
  if (highlights.length > 0) out.highlights = [...highlights];
  else delete out.highlights;
  return out;
}

function finish(before: TableBlock, rows: string[][], move: (r: CellRange) => CellRange | undefined): TableEdit {
  if (rows.some(isSeparatorCells)) return { refused: "dashes" };
  const table = withHighlights({ ...before, rows }, followHighlights(before, rows, move));
  const marks = followMarks(before, rows, move);
  if (marks.length > 0) table.marks = marks;
  else delete table.marks;
  return { table };
}

/** Write one cell. A line break becomes a space; `<<` / `^^` are written as text, not as a merge. */
export function setTableCell(t: TableBlock, row: number, col: number, text: string): TableEdit {
  const line = text.replace(/\s*[\r\n]+\s*/g, " ").trim();
  const literal = line === MERGE_LEFT || line === MERGE_UP ? `\`${line}\`` : line;
  const table = { ...t, rows: squared(t.rows) };
  const r = applyDataEditOps({ layout: "auto", placeholders: [], table }, [{ op: "setCell", row, col, text: literal }]);
  return r.skipped.length > 0 ? { refused: "dashes" } : finish(t, r.slide.table!.rows, (x) => x);
}

/** Rate the body cells of `range` with `glyph` (○◔◑◕●): it replaces the circle a cell starts with and keeps the words after
 *  it; a cell without a circle becomes the circle alone. */
export function rateCells(t: TableBlock, range: CellRange, glyph: string): TableBlock {
  const grid = tableGrid(t.rows, t.header);
  let table = t;
  for (let r = Math.max(range.r1, grid.headerRows); r <= range.r2; r++) for (let c = range.c1; c <= range.c2; c++) {
    if (!isAnchor(grid.at[r][c], r, c)) continue;
    const rest = cellRating(grid.at[r][c].text)?.rest;
    const edit = setTableCell(table, r, c, rest ? `${glyph} ${rest}` : glyph);
    if ("table" in edit) table = edit.table;
  }
  return table;
}

const grown = (from: number, to: number, at: number): [number, number] => [from >= at ? from + 1 : from, to >= at ? to + 1 : to];

/** Add an empty row above row `at` (= the row count: at the end). Inside a merged cell, the cell grows. */
export function insertTableRow(t: TableBlock, at: number): TableEdit {
  if (at < 1) return { refused: "header" };
  const rows = squared(t.rows);
  const grid = tableGrid(rows, t.header).at;
  const row = rows[0].map((_, c) => (at < rows.length && grid[at][c] === grid[at - 1][c] ? MERGE_UP : ""));
  rows.splice(at, 0, row);
  return finish(t, rows, (x) => { const [r1, r2] = grown(x.r1, x.r2, at); return { ...x, r1, r2 }; });
}

/** Add an empty column left of column `at` (= the column count: at the end). */
export function insertTableColumn(t: TableBlock, at: number): TableEdit {
  const rows = squared(t.rows);
  const grid = tableGrid(rows, t.header).at;
  const next = rows.map((row, r) => spliced(row, at, 0, at > 0 && at < row.length && grid[r][at] === grid[r][at - 1] ? MERGE_LEFT : ""));
  const wider = t.align ? withAlign(t, spliced(columnAligns(t), at, 0, "auto")) : t;
  return finish(wider, next, (x) => { const [c1, c2] = grown(x.c1, x.c2, at); return { ...x, c1, c2 }; });
}

/** Where from..to lies once first..last are gone; undefined = gone too. */
function shrunk(from: number, to: number, first: number, last: number): [number, number] | undefined {
  const n = last - first + 1;
  const a = from < first ? from : from > last ? from - n : first;
  const b = to > last ? to - n : to < first ? to : first - 1;
  return b < a ? undefined : [a, b];
}

/** Delete rows first..last. A merged cell reaching below them keeps its text. */
export function deleteTableRows(t: TableBlock, first: number, last: number): TableEdit {
  const rows = squared(t.rows);
  if (first < 1) return { refused: "header" };
  if (last - first + 1 >= rows.length - 1) return { refused: "last" };
  tableGrid(rows, t.header).at[last].forEach((cell, c) => {
    if (cell.r >= first && cell.r + cell.rowSpan - 1 > last) rows[last + 1][c] = c === cell.c ? cell.text : MERGE_LEFT;
  });
  rows.splice(first, last - first + 1);
  return finish(t, rows, (x) => { const r = shrunk(x.r1, x.r2, first, last); return r && { ...x, r1: r[0], r2: r[1] }; });
}

/** Delete columns first..last. A merged cell reaching to their right keeps its text. */
export function deleteTableColumns(t: TableBlock, first: number, last: number): TableEdit {
  const rows = squared(t.rows);
  if (last - first + 1 >= rows[0].length) return { refused: "last" };
  tableGrid(rows, t.header).at.forEach((line, r) => {
    const cell = line[last];
    if (cell.c >= first && cell.c + cell.colSpan - 1 > last) rows[r][last + 1] = r === cell.r ? cell.text : MERGE_UP;
  });
  const next = rows.map((row) => spliced(row, first, last - first + 1));
  const narrower = t.align ? withAlign(t, spliced(columnAligns(t), first, last - first + 1)) : t;
  return finish(narrower, next, (x) => { const c = shrunk(x.c1, x.c2, first, last); return c && { ...x, c1: c[0], c2: c[1] }; });
}

/** Split the merged cell at (row, col): its text stays in the first cell, the others become empty. */
export function splitTableCell(t: TableBlock, row: number, col: number): TableEdit {
  const rows = squared(t.rows);
  const { at } = tableGrid(rows, t.header);
  const cell = at[row][col];
  const next = rows.map((line, r) => line.map((text, c) => (at[r][c] === cell && !isAnchor(cell, r, c) ? "" : text)));
  return finish(t, next, (x) => x);
}
