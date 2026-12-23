/**
 * table-merge.ts — merged table cells (ADR-0046). A cell whose whole text is `<<` belongs to the cell on
 * its LEFT, `^^` to the cell ABOVE. The markers stay in `rows` as plain cell text (no schema change, the
 * Markdown round-trip is unchanged); this is the ONE place they are read (R8): the PPTX export, the
 * preview, the size estimates, the `<!-- mark: … cell= -->` targets and the diagnostics all ask tableGrid.
 * Pure (R2).
 */

export const MERGE_LEFT = "<<";
export const MERGE_UP = "^^";

const isMarker = (cell: string | undefined): boolean => cell === MERGE_LEFT || cell === MERGE_UP;

/** One drawn cell: its top-left position (0-based) and how many rows / columns it covers. */
export interface TableCell {
  r: number;
  c: number;
  rowSpan: number;
  colSpan: number;
  text: string;
}

export interface TableGrid {
  /** at[r][c] = the drawn cell covering that position (every position of a merged cell → the same object). */
  at: TableCell[][];
  /** How many leading rows are the header: 1, or more when a header cell is merged downwards (a two-tier
   *  header). 0 without a header. */
  headerRows: number;
  /** Any cell covers more than one position. */
  merged: boolean;
  /** Any cell covers more than one row. */
  rowMerged: boolean;
  /** Markers that join nothing (no such neighbour, or not a rectangle): drawn as the text they are. */
  strays: TableCell[];
}

/** Does row `r` continue the merged cell at column `c`, `span` wide? `^^` first, then `^^` or `<<`. */
function continues(row: string[], c: number, span: number): boolean {
  return row[c] === MERGE_UP && row.slice(c + 1, c + span).every(isMarker) && c + span <= row.length;
}

export function tableGrid(rows: readonly string[][], header: boolean): TableGrid {
  const ncol = Math.max(1, ...rows.map((r) => r.length));
  const src = rows.map((r) => Array.from({ length: ncol }, (_, c) => r[c] ?? ""));
  const at: (TableCell | undefined)[][] = src.map((r) => r.map(() => undefined));
  const strays: TableCell[] = [];
  let merged = false;
  let rowMerged = false;
  src.forEach((row, r) => row.forEach((text, c) => {
    if (at[r][c]) return; // already covered by a cell above / to the left
    const cell: TableCell = { r, c, rowSpan: 1, colSpan: 1, text };
    if (isMarker(text)) strays.push(cell);
    else {
      while (c + cell.colSpan < ncol && row[c + cell.colSpan] === MERGE_LEFT && !at[r][c + cell.colSpan]) cell.colSpan++;
      while (r + cell.rowSpan < src.length && continues(src[r + cell.rowSpan], c, cell.colSpan)) cell.rowSpan++;
    }
    for (let y = r; y < r + cell.rowSpan; y++) for (let x = c; x < c + cell.colSpan; x++) at[y][x] = cell;
    merged ||= cell.rowSpan > 1 || cell.colSpan > 1;
    rowMerged ||= cell.rowSpan > 1;
  }));
  const grid = at as TableCell[][];
  let headerRows = header ? Math.min(1, src.length) : 0;
  for (let r = 0; r < headerRows; r++) for (const cell of grid[r]) headerRows = Math.max(headerRows, cell.r + cell.rowSpan);
  return { at: grid, headerRows, merged, rowMerged, strays };
}

/** The position (r, c) is where its cell is drawn (not one covered by a merged cell). */
export const isAnchor = (cell: TableCell, r: number, c: number): boolean => cell.r === r && cell.c === c;

/** A body row with a shaded band: every other row, counted from the end of the header. */
export function isBandRow(grid: TableGrid, r: number): boolean {
  return r >= grid.headerRows && (r - Math.max(1, grid.headerRows)) % 2 !== 0;
}

/** Each body row's cell texts for a surface that has no table (bullets): a cell merged from above repeats
 *  its text, one merged from the left is left out. */
export function bodyRowTexts(rows: readonly string[][], header: boolean): string[][] {
  return tableGrid(rows, header).at.slice(header ? 1 : 0).map((row) => row.filter((cell, c) => cell.c === c).map((cell) => cell.text));
}

/** Never-silent: the message for markers that join nothing, or undefined. Rows / columns are 1-based with
 *  the header as row 1, like `<!-- mark: … cell=行,列 -->`. */
export function strayMergeMessage(rows: readonly string[][], header: boolean): string | undefined {
  const { strays } = tableGrid(rows, header);
  if (strays.length === 0) return undefined;
  const list = strays.slice(0, 5).map((s) => `${s.r + 1} 行 ${s.c + 1} 列の「${s.text}」`).join("、");
  return `表の結合の指定 ${list}${strays.length > 5 ? ` ほか ${strays.length - 5} 個` : ""} は結合できず、文字のまま描かれます。` +
    "`<<` は左、`^^` は上のセルとつなぎ、結合したセル全体が四角形になるように書きます（文字として出すときは `` `<<` `` のようにコードにします）";
}
