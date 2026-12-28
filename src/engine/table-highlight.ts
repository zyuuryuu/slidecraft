/**
 * table-highlight.ts — emphasis inside a table: a tinted column, row or cell, written right below the table as
 *
 *   <!-- highlight: col=3 -->              the whole column (its header too), tinted and outlined
 *   <!-- highlight: row=4 accent2 -->      the whole row, in another theme colour
 *   <!-- highlight: cell=2,3 -->           one cell; `cell=2,1:2,3` a range; `cell="◎"` by its text
 *
 * Rows and columns are 1-based with the header as row 1, like `<!-- mark: … -->`. The colour is one of the
 * theme's accents (accent1 unless named), never a literal. tableCellStyles is the ONE place a cell's fill, text
 * colour and outline are decided: the PPTX export and the preview both draw what it returns (R8). Pure (R2).
 */
import { TableHighlightSchema, type TableBlock, type TableHighlight } from "./slide-schema";
import { isBandRow, strayMergeMessage, type TableGrid } from "./table-merge";
import { markCellRange, pointAt, sameRange, wholeCells, type CellRange } from "./table-marks";
import { parseCellTarget, quote } from "./figure-marks";
import { applyLum, type SchemeSpec } from "./layout-block-color";
import { BAND_FILL, BODY_TEXT, BORDER, contrast, tableHeaderColors, type TableHeaderColors } from "./table-colors";

export type Accent = NonNullable<TableHighlight["color"]>;
export const ACCENTS: readonly Accent[] = TableHighlightSchema.shape.color.unwrap().options;

const HIGHLIGHT_LINE_RE = /^<!--\s*highlight:([\s\S]*?)-->$/;
const LINE_TARGET_RE = /^(col|row)=(\d+)$/;

/** Parse a highlight line → the highlight, or why it is malformed; null when it is not one. */
export function parseHighlightLine(trimmed: string): { highlight: TableHighlight } | { error: string } | null {
  const m = HIGHLIGHT_LINE_RE.exec(trimmed);
  if (!m) return null;
  const [target, color, ...rest] = m[1].trim().match(/[^\s"]*"[^"]*"|\S+/g) ?? [];
  const line = LINE_TARGET_RE.exec(target ?? "");
  const n = Number(line?.[2]);
  if (line && n === 0) return { error: "行と列は 1 から数えます（見出しの行が 1 行目）" };
  const where = line ? { where: line[1] === "col" ? { col: n } : { row: n } } : parseCellTarget(target ?? "");
  if (!where) return { error: "場所は col=列、row=行、cell=行,列、cell=\"文字\" のどれかで書きます" };
  if ("error" in where) return where;
  if (rest.length > 0) return { error: "場所の後に書けるのは色 1 つだけです" };
  if (color !== undefined && !ACCENTS.some((a) => a === color)) return { error: `色「${color}」は使えません（テーマの色 accent1〜accent6）` };
  return { highlight: { ...where.where, ...(color ? { color: color as Accent } : {}) } };
}

/** The line for a highlight — the parser's inverse. */
export function highlightLine(h: TableHighlight): string {
  const c = h.cell;
  const where = h.col !== undefined ? `col=${h.col}`
    : h.row !== undefined ? `row=${h.row}`
      : c ? `cell=${c.row},${c.col}${c.row2 !== undefined && c.col2 !== undefined ? `:${c.row2},${c.col2}` : ""}`
        : `cell="${quote(h.text ?? "")}"`;
  return `<!-- highlight: ${where}${h.color ? ` ${h.color}` : ""} -->`;
}

export type { TableHighlight };

type TableRows = Pick<TableBlock, "rows" | "header">;

/** The cells `h` covers, 0-based — may lie outside the table; undefined = no cell has its text. */
export function highlightRange(table: TableRows, h: TableHighlight): CellRange | undefined {
  const last = { r: table.rows.length - 1, c: Math.max(1, ...table.rows.map((r) => r.length)) - 1 };
  if (h.col !== undefined) return { r1: 0, r2: last.r, c1: h.col - 1, c2: h.col - 1 };
  if (h.row !== undefined) return { r1: h.row - 1, r2: h.row - 1, c1: 0, c2: last.c };
  return markCellRange(table, { shape: "rect", cell: h.cell, text: h.text }) ?? undefined;
}

/** The highlights of `before` after its rows became `rows`, each still on the cells it was on (`move`, as in
 *  table-marks.followMarks); one whose cells are gone goes too, one that pointed nowhere stays as it is. */
export function followHighlights(before: TableBlock, rows: string[][], move: (r: CellRange) => CellRange | undefined): TableHighlight[] {
  return (before.highlights ?? []).flatMap((h) => {
    if (highlightProblem(before, h)) return [h];
    const from = highlightRange(before, h)!;
    const to = move(from) ?? (h.col === undefined && h.row === undefined ? move(wholeCells(before, from)) : undefined);
    if (!to) return [];
    if (h.col !== undefined) return [{ ...h, col: to.c1 + 1 }];
    if (h.row !== undefined) return [{ ...h, row: to.r1 + 1 }];
    const now = highlightRange({ rows, header: before.header }, h);
    return [now && sameRange(now, to) ? h : { cell: pointAt({ shape: "rect" }, to).cell, ...(h.color ? { color: h.color } : {}) }];
  });
}

/** Never-silent: why `h` draws nothing on this table, or undefined. */
export function highlightProblem(table: TableRows, h: TableHighlight): string | undefined {
  const range = highlightRange(table, h);
  if (!range) return `「${h.text}」を含むセルがありません`;
  const cols = Math.max(1, ...table.rows.map((r) => r.length));
  if (range.r2 < table.rows.length && range.c2 < cols) return undefined;
  return `${range.r2 >= table.rows.length ? `${range.r2 + 1} 行目` : `${range.c2 + 1} 列目`}がありません（表は ${table.rows.length} 行 × ${cols} 列）`;
}

/** What the review says about a table's notations that draw nothing: a merge that joins nothing, a highlight that
 *  points nowhere. */
export function tableNotationIssues(table: TableRows & { highlights?: readonly TableHighlight[] }): { id: "table-merge-invalid" | "table-highlight-invalid"; message: string }[] {
  const stray = strayMergeMessage(table.rows, table.header);
  return [
    ...(stray ? [{ id: "table-merge-invalid" as const, message: stray }] : []),
    ...(table.highlights ?? []).flatMap((h) => {
      const why = highlightProblem(table, h);
      return why ? [{ id: "table-highlight-invalid" as const, message: `表の色の指定 ${highlightLine(h)} は効きません: ${why}` }] : [];
    }),
  ];
}

/** The review's message for a line the parser could not use. */
export const highlightDroppedMessage = (detail = "書式が違います"): string =>
  `表の色の指定（<!-- highlight: … -->）が効きません: ${detail}。書式は <!-- highlight: col=3 --> や <!-- highlight: cell=2,3 accent2 --> で、表のすぐ下に置きます`;

/** A colour as the preview draws it, and as PowerPoint refers to it (absent = a fixed colour). */
export interface CellColor { hex: string; scheme?: SchemeSpec }
type Side = "l" | "r" | "t" | "b";
/** `outline` = the emphasised sides; the others keep the table's thin line. */
export interface CellStyle { fill: CellColor; text: CellColor; outline: Partial<Record<Side, CellColor>> }

/** The outline of an emphasised column / row (pt). */
export const OUTLINE_PT = 2;

const READABLE = 4.5;
const VISIBLE = 10; // least difference (one RGB channel, of 255) between a pale fill and the plain rows
// PowerPoint's own "lighter 80%", else stronger (60%) or paler, else (an accent that is pale itself) "darker 15%"; on a dark table "darker 50%", else darker.
const LIGHTER: SchemeSpec[] = [...[0.2, 0.4, 0.1].map((p) => ({ val: "", lumMod: p, lumOff: 1 - p })), { val: "", lumMod: 0.85 }];
const DARKER: SchemeSpec[] = [0.5, 0.35, 0.2].map((p) => ({ val: "", lumMod: p }));

const channelGap = (a: string, b: string): number =>
  Math.max(...[0, 2, 4].map((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16))));

/** The solid colour, the header cell's colours and the pale fill of one accent. The pale fill is the first
 *  step the body text stays readable on and that differs from the plain and banded rows. */
function accentColors(theme: Readonly<Record<string, string>> | undefined, accent: Accent, head: TableHeaderColors) {
  const val = theme?.[accent] ? accent : "accent1";
  const hex = theme?.[val] ?? head.fill;
  const color = (hexOut: string, spec: SchemeSpec): CellColor => (theme?.[val] ? { hex: hexOut, scheme: { ...spec, val } } : { hex: hexOut });
  const own = tableHeaderColors(theme?.[val] ? { ...theme, accent1: hex } : undefined);
  const ink = head.body?.text ?? BODY_TEXT;
  const base = head.body?.fill ?? "FFFFFF";
  const rows = [base, head.body?.band ?? BAND_FILL];
  const steps = contrast(ink, "FFFFFF") > contrast(ink, "000000") ? LIGHTER : DARKER;
  const tints = steps.map((s) => color(applyLum(hex, s.lumMod, s.lumOff), s)).filter((t) => contrast(ink, t.hex) >= READABLE);
  return {
    solid: color(hex, { val }),
    headText: { hex: own.text, ...(own.textScheme ? { scheme: { val: own.textScheme } } : {}) } as CellColor,
    tint: tints.find((t) => rows.every((r) => channelGap(t.hex, r) >= VISIBLE)) ?? tints[0] ?? { hex: base, ...(head.body ? { scheme: { val: head.body.fillScheme } } : {}) },
  };
}

/** Every position's fill, text colour and outline: header, bands and body as before, then the highlights in the order
 *  written (a later one wins). A merged cell is coloured whole. */
export function tableCellStyles(
  table: TableRows, grid: TableGrid, head: TableHeaderColors,
  highlights: readonly TableHighlight[] = [], theme?: Readonly<Record<string, string>>,
): CellStyle[][] {
  const b = head.body;
  const scheme = (val?: string) => (val ? { scheme: { val } } : {});
  const styles: CellStyle[][] = grid.at.map((row) => row.map((cell): CellStyle => {
    if (cell.r < grid.headerRows) return { fill: { hex: head.fill, ...scheme(head.fillScheme) }, text: { hex: head.text, ...scheme(head.textScheme) }, outline: {} };
    const band = isBandRow(grid, cell.r);
    const fill = b ? (band ? { hex: b.band } : { hex: b.fill, ...scheme(b.fillScheme) }) : { hex: band ? BAND_FILL : "FFFFFF" };
    return { fill, text: b ? { hex: b.text, ...scheme(b.textScheme) } : { hex: BODY_TEXT }, outline: {} };
  }));
  for (const h of highlights) {
    if (highlightProblem(table, h)) continue;
    const range = wholeCells(table, highlightRange(table, h)!);
    const c = accentColors(theme, h.color ?? "accent1", head);
    const whole = h.col !== undefined || h.row !== undefined;
    for (let r = range.r1; r <= range.r2; r++) for (let x = range.c1; x <= range.c2; x++) {
      const s = styles[r][x];
      const header = grid.at[r][x].r < grid.headerRows;
      s.fill = header ? c.solid : c.tint;
      if (header) s.text = c.headText;
      if (!whole || (header && c.solid.hex === head.fill)) continue; // on a header of the same colour a line would only hide the cell's edges
      // Both cells sharing an edge carry it, so neither PowerPoint nor the browser has to choose between two lines.
      if (r === range.r1) { s.outline.t = c.solid; if (r > 0) styles[r - 1][x].outline.b = c.solid; }
      if (r === range.r2) { s.outline.b = c.solid; if (r + 1 < styles.length) styles[r + 1][x].outline.t = c.solid; }
      if (x === range.c1) { s.outline.l = c.solid; if (x > 0) styles[r][x - 1].outline.r = c.solid; }
      if (x === range.c2) { s.outline.r = c.solid; if (x + 1 < styles[r].length) styles[r][x + 1].outline.l = c.solid; }
    }
  }
  return styles;
}

/** The table's thin line. */
export const tableBorder = (head: TableHeaderColors): string => head.body?.border ?? BORDER;
