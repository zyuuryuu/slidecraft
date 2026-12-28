/**
 * table-highlight.ts — emphasis inside a table: a tinted column, row or cell, written right below the table as
 *
 *   <!-- highlight: col=3 -->              the whole column (its header too), tinted and outlined
 *   <!-- highlight: row=4 accent2 -->      the whole row, in another theme colour
 *   <!-- highlight: cell=2,3 -->           one cell; `cell=2,1:2,3` a range; `cell="◎"` by its text
 *
 * With a word after the place the line shows values instead (ADR-0052):
 *
 *   <!-- highlight: cell=2,2:6,7 scale -->   the higher the number (or 低・中・高 …), the stronger the shade
 *   <!-- highlight: col=3 bar accent2 -->    a bar beside each number of the column (drawn by table-visuals.ts)
 *   <!-- highlight: cell=2,2:6,7 scale good=low -->   low is good: red at the high end, green at the low one
 *
 * Rows and columns are 1-based with the header as row 1, like `<!-- mark: … -->`. The colour is one of the
 * theme's accents (accent1 unless named), never a literal. tableCellStyles is the ONE place a cell's fill, text
 * colour and outline are decided: the PPTX export and the preview both draw what it returns (R8). Pure (R2).
 */
import { TableHighlightSchema, type TableBlock, type TableHighlight } from "./slide-schema";
import { isAnchor, isBandRow, strayMergeMessage, tableGrid, type TableGrid } from "./table-merge";
import { markCellRange, pointAt, sameRange, wholeCells, type CellRange } from "./table-marks";
import { parseCellTarget, quote } from "./figure-marks";
import { applyLum, type SchemeSpec } from "./layout-block-color";
import { areChanges, cellNumber, cellShares, cellValues, saysNothing, shareNames, topStep } from "./table-values";
import { hasSides } from "./opinion-colors";
import { amountColor, changeShade, directionColors, judgedShade, scaleSteps, shadeColor, textOn, type CellColor } from "./table-scale";
import { BAND_FILL, BODY_TEXT, BORDER, contrast, tableHeaderColors, type TableHeaderColors } from "./table-colors";

export type Accent = NonNullable<TableHighlight["color"]>;
export const ACCENTS: readonly Accent[] = TableHighlightSchema.shape.color.unwrap().options;

const STYLES = TableHighlightSchema.shape.style.unwrap().options;
const GOODS = TableHighlightSchema.shape.good.unwrap().options;

const HIGHLIGHT_LINE_RE = /^<!--\s*highlight:([\s\S]*?)-->$/;
const LINE_TARGET_RE = /^(col|row)=(\d+)$/;

/** Parse a highlight line → the highlight, or why it is malformed; null when it is not one. */
export function parseHighlightLine(trimmed: string): { highlight: TableHighlight } | { error: string } | null {
  const m = HIGHLIGHT_LINE_RE.exec(trimmed);
  if (!m) return null;
  const [target, ...words] = m[1].trim().match(/[^\s"]*"[^"]*"|\S+/g) ?? [];
  const line = LINE_TARGET_RE.exec(target ?? "");
  const n = Number(line?.[2]);
  if (line && n === 0) return { error: "行と列は 1 から数えます（見出しの行が 1 行目）" };
  const where = line ? { where: line[1] === "col" ? { col: n } : { row: n } } : parseCellTarget(target ?? "");
  if (!where) return { error: "場所は col=列、row=行、cell=行,列、cell=\"文字\" のどれかで書きます" };
  if ("error" in where) return where;
  const style = STYLES.find((s) => words.includes(s));
  const good = GOODS.find((g) => words.includes(`good=${g}`));
  if (good && !style) return { error: `good=${good} は scale か bar と一緒に書きます` };
  const [color, ...rest] = words.filter((w) => w !== style && w !== `good=${good}`);
  if (rest.length > 0) return { error: "場所の後に書けるのは、scale か bar のどちらか、good=high か good=low、色 1 つだけです" };
  if (color !== undefined && !ACCENTS.some((a) => a === color)) return { error: `「${color}」は使えません（書けるのはテーマの色 accent1〜accent6 と scale / bar / good=high / good=low）` };
  return { highlight: { ...where.where, ...(color ? { color: color as Accent } : {}), ...(style ? { style } : {}), ...(good ? { good } : {}) } };
}

/** The line for a highlight — the parser's inverse. */
export function highlightLine(h: TableHighlight): string {
  const c = h.cell;
  const where = h.col !== undefined ? `col=${h.col}`
    : h.row !== undefined ? `row=${h.row}`
      : c ? `cell=${c.row},${c.col}${c.row2 !== undefined && c.col2 !== undefined ? `:${c.row2},${c.col2}` : ""}`
        : `cell="${quote(h.text ?? "")}"`;
  return `<!-- highlight: ${where}${h.style ? ` ${h.style}` : ""}${h.good ? ` good=${h.good}` : ""}${h.color ? ` ${h.color}` : ""} -->`;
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
    if (placeProblem(before, h)) return [h];
    const from = highlightRange(before, h)!;
    const to = move(from) ?? (h.col === undefined && h.row === undefined ? move(wholeCells(before, from)) : undefined);
    if (!to) return [];
    if (h.col !== undefined) return [{ ...h, col: to.c1 + 1 }];
    if (h.row !== undefined) return [{ ...h, row: to.r1 + 1 }];
    const now = highlightRange({ rows, header: before.header }, h);
    return [now && sameRange(now, to) ? h : { cell: pointAt({ shape: "rect" }, to).cell, ...(h.color ? { color: h.color } : {}), ...(h.style ? { style: h.style } : {}), ...(h.good ? { good: h.good } : {}) }];
  });
}

/** Never-silent: why `h` draws nothing on this table, or leaves some of its cells out; else undefined. */
export const highlightProblem = (table: TableRows, h: TableHighlight): string | undefined =>
  placeProblem(table, h) ?? (h.style && valueProblem(table, h));

/** Why `h` points at no cell of this table, or undefined. */
function placeProblem(table: TableRows, h: TableHighlight): string | undefined {
  const range = highlightRange(table, h);
  if (!range) return `「${h.text}」を含むセルがありません`;
  const cols = Math.max(1, ...table.rows.map((r) => r.length));
  if (range.r2 < table.rows.length && range.c2 < cols) return undefined;
  return `${range.r2 >= table.rows.length ? `${range.r2 + 1} 行目` : `${range.c2 + 1} 列目`}がありません（表は ${table.rows.length} 行 × ${cols} 列）`;
}

/** One body cell a scale or bar covers, with its value (undefined = none); a bar split into shares has their sum. */
export interface ValueCell { r: number; c: number; text: string; value?: number }

/** The body cells `h` covers with what they say as values: read together, as words mean a step only beside each other. */
export function valueCells(table: TableRows, h: TableHighlight): ValueCell[] {
  const range = highlightRange(table, h);
  const grid = tableGrid(table.rows, table.header);
  if (!range || range.r2 >= grid.at.length || range.c2 >= grid.at[0].length) return [];
  const cells: { r: number; c: number; text: string }[] = [];
  for (let r = Math.max(range.r1, grid.headerRows); r <= range.r2; r++) for (let c = range.c1; c <= range.c2; c++) {
    if (isAnchor(grid.at[r][c], r, c)) cells.push({ r, c, text: grid.at[r][c].text });
  }
  const values = cellValues(cells.map((x) => x.text));
  return cells.map((x, i) => ({ ...x, value: h.style === "bar" ? cellNumber(x.text) ?? cellShares(x.text)?.reduce((a, p) => a + p.value, 0) : values[i] }));
}

/** Why a scale or bar leaves cells out, or undefined. A row's first cell is its name, not a value. */
function valueProblem(table: TableRows, h: TableHighlight): string | undefined {
  const cells = valueCells(table, h);
  const what = h.style === "bar" ? "数" : "数（または 低・中・高 などの段階）";
  if (!cells.some((c) => c.value !== undefined)) return `${what}として読めるセルがありません`;
  const lost = cells.filter((c) => c.value === undefined && !saysNothing(c.text) && !(h.row !== undefined && c.c === 0));
  return lost.length > 0 ? `${lost.slice(0, 3).map((c) => `「${c.text}」`).join("、")}は${what}として読めません` : undefined;
}

/** Whether green and red can say which of these values are good: shades always, bars only of changes. */
export const canJudge = (table: TableRows, h: TableHighlight): boolean =>
  h.style === "scale" || (h.style === "bar" && areChanges(valueCells(table, h)));

/** What the review says about a table's notations that draw nothing: a merge that joins nothing, a highlight that
 *  points nowhere. */
export function tableNotationIssues(table: TableRows & { highlights?: readonly TableHighlight[] }): { id: "table-merge-invalid" | "table-highlight-invalid"; message: string }[] {
  const stray = strayMergeMessage(table.rows, table.header);
  return [
    ...(stray ? [{ id: "table-merge-invalid" as const, message: stray }] : []),
    ...(table.highlights ?? []).flatMap((h) => {
      const why = highlightProblem(table, h);
      return why ? [{ id: "table-highlight-invalid" as const, message: `表の色の指定 ${highlightLine(h)} ${h.style && valueCells(table, h).some((c) => c.value !== undefined) ? "に色や棒の付かないセルがあります" : "は効きません"}: ${why}` }]
        : h.good && !canJudge(table, h) ? [{ id: "table-highlight-invalid" as const, message: `表の色の指定 ${highlightLine(h)} の good は効きません: 棒では、「+」か「-」の付いた増減の数だけに付きます` }]
        : h.good && h.color ? [{ id: "table-highlight-invalid" as const, message: `表の色の指定 ${highlightLine(h)} の色は使われません: good を書くと、緑と赤になります` }] : [];
    }),
  ];
}

/** The review's message for a line the parser could not use. */
export const highlightDroppedMessage = (detail = "書式が違います"): string =>
  `表の色の指定（<!-- highlight: … -->）が効きません: ${detail}。書式は <!-- highlight: col=3 --> や <!-- highlight: cell=2,3 accent2 --> で、表のすぐ下に置きます`;

export type { CellColor };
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
function accentColors(theme: Readonly<Record<string, string>> | undefined, accent: CellColor, head: TableHeaderColors) {
  const { hex, scheme } = accent;
  const color = (hexOut: string, spec: SchemeSpec): CellColor => (scheme ? { hex: hexOut, scheme: { ...spec, val: scheme.val } } : { hex: hexOut });
  const own = tableHeaderColors(theme?.accent1 ? { ...theme, accent1: hex } : undefined);
  const ink = head.body?.text ?? BODY_TEXT;
  const base = head.body?.fill ?? "FFFFFF";
  const rows = [base, head.body?.band ?? BAND_FILL];
  const steps = contrast(ink, "FFFFFF") > contrast(ink, "000000") ? LIGHTER : DARKER;
  const tints = steps.map((s) => color(applyLum(hex, s.lumMod, s.lumOff), s)).filter((t) => contrast(ink, t.hex) >= READABLE);
  return {
    solid: accent,
    headText: { hex: own.text, ...(own.textScheme ? { scheme: { val: own.textScheme } } : {}) } as CellColor,
    tint: tints.find((t) => rows.every((r) => channelGap(t.hex, r) >= VISIBLE)) ?? tints[0] ?? { hex: base, ...(head.body ? { scheme: { val: head.body.fillScheme } } : {}) },
  };
}

/** The theme colour a highlight names, as the theme has it (without a theme: the header's). */
export function accentOf(theme: Readonly<Record<string, string>> | undefined, accent: Accent = "accent1", head: TableHeaderColors): CellColor {
  const val = theme?.[accent] ? accent : "accent1";
  return theme?.[val] ? { hex: theme[val], scheme: { val } } : { hex: head.fill };
}

/** Whether the bars of the line are split into parts with a good and a bad side (`満足 / 不満` in the header). */
export const saysOpinions = (table: TableRows, h: TableHighlight): boolean =>
  h.style === "bar" && valueCells(table, h).some((v) => hasSides(shareNames(table.rows[0]?.[v.c] ?? "")) && cellShares(v.text));

/** The colour of the bars, the shares or the ratings: the one the line names, else the first accent that is neither green
 *  nor red, or a gray. An amount in a template's red would read as bad, one in its green as good. */
export const amountAccent = (theme: Readonly<Record<string, string>> | undefined, accent: Accent | undefined, head: TableHeaderColors): CellColor =>
  accent ? accentOf(theme, accent, head) : amountColor(ACCENTS.filter((a) => a === "accent1" || theme?.[a]).map((a) => accentOf(theme, a, head)), head.body?.fill ?? "FFFFFF");

/** The colour the values of the line `h` are drawn in: amountAccent for bars. A scale without a named colour takes accent1,
 *  whose shades show how much; where the table also says good and bad in green and red, amountAccent. */
export function valueColor(table: TableRows & { highlights?: readonly TableHighlight[] }, theme: Readonly<Record<string, string>> | undefined, line: Pick<TableHighlight, "style" | "color">, head: TableHeaderColors): CellColor {
  const accent = line.color;
  if (line.style === "bar") return amountAccent(theme, accent, head);
  return accent || !saysGoodAndBad(table) ? accentOf(theme, accent, head) : amountAccent(theme, accent, head);
}

/** Whether a line of the table shows good and bad in green and red: changes, `good=`, or shares such as 満足 / 不満. */
const saysGoodAndBad = (table: TableRows & { highlights?: readonly TableHighlight[] }): boolean =>
  (table.highlights ?? []).some((h) => (h.good ? canJudge(table, h) : h.style !== undefined && !h.color && (areChanges(valueCells(table, h)) || saysOpinions(table, h))));

/** The colour of an emphasis: the one the line names, else accent1. Beside green and red values it is neither of the two: a
 *  row over its budget on a pale green would look like a good one. */
export const emphasisColor = (table: TableRows & { highlights?: readonly TableHighlight[] }, theme: Readonly<Record<string, string>> | undefined, h: TableHighlight, head: TableHeaderColors): CellColor =>
  h.color || !saysGoodAndBad(table) ? accentOf(theme, h.color, head) : amountAccent(theme, undefined, head);

/** Every position's fill, text colour and outline: header, bands and body as before, then the highlights in the order
 *  written (a later one wins). A merged cell is coloured whole. Shades come first whatever the order: an emphasis on a shaded
 *  cell is a line around it in the text colour, as a tint there would read as another value. */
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
  const paper: CellColor = { hex: b?.fill ?? "FFFFFF", ...scheme(b?.fillScheme) };
  const ink: CellColor = { hex: b?.text ?? BODY_TEXT, ...scheme(b?.textScheme) };
  const shaded = new Set<CellStyle>();
  // Both cells sharing an edge carry it, so neither PowerPoint nor the browser has to choose between two lines.
  const outline = (range: CellRange, r: number, x: number, line: CellColor) => {
    if (r === range.r1) { styles[r][x].outline.t = line; if (r > 0) styles[r - 1][x].outline.b = line; }
    if (r === range.r2) { styles[r][x].outline.b = line; if (r + 1 < styles.length) styles[r + 1][x].outline.t = line; }
    if (x === range.c1) { styles[r][x].outline.l = line; if (x > 0) styles[r][x - 1].outline.r = line; }
    if (x === range.c2) { styles[r][x].outline.r = line; if (x + 1 < styles[r].length) styles[r][x + 1].outline.l = line; }
  };
  for (const h of highlights.filter((x) => x.style === "scale")) {
    const cells = valueCells(table, h);
    const { above, below, fixed } = directionColors(valueColor({ ...table, highlights }, theme, h, head), h.color !== undefined, h.good, cells, [paper.hex]);
    const judged = areChanges(cells) ? undefined : h.good;
    scaleSteps(cells.map((c) => c.value), topStep(cells.map((c) => c.text))).forEach((step, i) => {
      if (!step) return;
      const { r, c } = cells[i];
      const fill = judged ? judgedShade(judged, step.t, paper.hex) : fixed ? changeShade(step.t, step.negative === (h.good !== "low"), paper.hex) : shadeColor(step.negative ? below : above, step.t, paper.hex);
      const whole = wholeCells(table, { r1: r, r2: r, c1: c, c2: c });
      for (let y = whole.r1; y <= whole.r2; y++) for (let x = whole.c1; x <= whole.c2; x++) {
        styles[y][x].fill = fill;
        styles[y][x].text = textOn(fill.hex, ink, paper);
        shaded.add(styles[y][x]);
        outline(whole, y, x, paper);
      }
    });
  }
  for (const h of highlights) {
    if (h.style || highlightProblem(table, h)) continue;
    const range = wholeCells(table, highlightRange(table, h)!);
    const c = accentColors(theme, emphasisColor({ ...table, highlights }, theme, h, head), head);
    const whole = h.col !== undefined || h.row !== undefined;
    const cellsOf = styles.slice(range.r1, range.r2 + 1).flatMap((row) => row.slice(range.c1, range.c2 + 1));
    const onShade = cellsOf.some((s) => shaded.has(s));
    const line = onShade ? (h.color ? c.solid : ink) : c.solid;
    for (let r = range.r1; r <= range.r2; r++) for (let x = range.c1; x <= range.c2; x++) {
      const s = styles[r][x];
      const header = grid.at[r][x].r < grid.headerRows;
      if (!shaded.has(s)) s.fill = header ? c.solid : c.tint;
      if (header) s.text = c.headText;
      if (!(whole || onShade) || (header && line.hex === head.fill)) continue; // on a header of the same colour a line would only hide the cell's edges
      outline(range, r, x, line);
    }
  }
  return styles;
}

/** The table's thin line. */
export const tableBorder = (head: TableHeaderColors): string => head.body?.border ?? BORDER;
