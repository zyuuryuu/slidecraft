/**
 * table-marks.ts — WHICH cells a `<!-- mark: … cell= -->` on a table points at (#858), and how the marks
 * follow the table when its rows, columns or texts are edited (#989). The drawing (figure-marks-layout) and
 * the slide form read the same markCellRange, so what the form outlines is what is drawn (R8). Pure (R2).
 */
import type { FigureMark, TableBlock } from "./slide-schema";
import { tableGrid } from "./table-merge";
import { inlinePlainText } from "./md-inline";

/** A block of cells, 0-based and inclusive (row 0 = the header). */
export interface CellRange { r1: number; c1: number; r2: number; c2: number }

type TableRows = Pick<TableBlock, "rows" | "header">;

/** The cells `mark` points at — a position may lie outside the table. undefined = no cell has its text;
 *  null = it is placed by percent. A text matches a whole cell first, else the first cell containing it. */
export function markCellRange(table: TableRows, mark: FigureMark): CellRange | undefined | null {
  if (mark.cell) {
    const { row, col, row2 = row, col2 = col } = mark.cell;
    return { r1: Math.min(row, row2) - 1, c1: Math.min(col, col2) - 1, r2: Math.max(row, row2) - 1, c2: Math.max(col, col2) - 1 };
  }
  if (mark.text === undefined) return null;
  const text = mark.text;
  const cells = tableGrid(table.rows, table.header).at.flat().map((cell) => ({ v: inlinePlainText(cell.text).trim(), cell }));
  const hit = (cells.find((x) => x.v === text) ?? cells.find((x) => x.v.includes(text)))?.cell;
  return hit && { r1: hit.r, c1: hit.c, r2: hit.r, c2: hit.c };
}

export const sameRange = (a: CellRange, b: CellRange): boolean => a.r1 === b.r1 && a.c1 === b.c1 && a.r2 === b.r2 && a.c2 === b.c2;

export const rangesMeet = (a: CellRange, b: CellRange): boolean => a.r1 <= b.r2 && b.r1 <= a.r2 && a.c1 <= b.c2 && b.c1 <= a.c2;

/** `range` grown until it cuts through no merged cell. */
export function wholeCells(table: TableRows, range: CellRange): CellRange {
  const { at } = tableGrid(table.rows, table.header);
  let out = range;
  for (;;) {
    const cells = at.slice(out.r1, out.r2 + 1).flatMap((row) => row.slice(out.c1, out.c2 + 1));
    const next = {
      r1: Math.min(out.r1, ...cells.map((c) => c.r)), c1: Math.min(out.c1, ...cells.map((c) => c.c)),
      r2: Math.max(out.r2, ...cells.map((c) => c.r + c.rowSpan - 1)), c2: Math.max(out.c2, ...cells.map((c) => c.c + c.colSpan - 1)),
    };
    if (sameRange(next, out)) return out;
    out = next;
  }
}

/** `mark` pointing at `range` by position (its shape and label kept). */
export function pointAt(mark: Pick<FigureMark, "shape" | "label">, range: CellRange): FigureMark {
  const one = range.r1 === range.r2 && range.c1 === range.c2;
  return {
    shape: mark.shape,
    cell: { row: range.r1 + 1, col: range.c1 + 1, ...(one ? {} : { row2: range.r2 + 1, col2: range.c2 + 1 }) },
    ...(mark.label ? { label: mark.label } : {}),
  };
}

/**
 * The marks of `before` after its rows became `rows`: each keeps pointing at the cells it pointed at, which
 * `move` says where they went (undefined = deleted, and the mark goes with them). A mark is rewritten only when
 * it would otherwise point elsewhere; one by text is then written by position. One that pointed at nothing, or
 * is placed by percent, stays as it is.
 */
export function followMarks(before: TableBlock, rows: string[][], move: (r: CellRange) => CellRange | undefined): FigureMark[] {
  const after = { rows, header: before.header };
  return (before.marks ?? []).flatMap((mark) => {
    const from = markCellRange(before, mark);
    if (!from) return [mark];
    const to = move(from) ?? move(wholeCells(before, from)); // a merged cell outlives the row its mark names
    if (!to) return [];
    const now = markCellRange(after, mark);
    return [now && sameRange(now, to) ? mark : pointAt(mark, to)];
  });
}
