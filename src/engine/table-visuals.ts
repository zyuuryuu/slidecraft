/**
 * table-visuals.ts — what a table draws over its cells (ADR-0052): a bar beside each number of a
 * `<!-- highlight: col=3 bar -->`, and a partly filled circle for each rating written as ○◔◑◕●. Also how the cells make
 * room for them: their alignment, their side margins and the text left to write. The PPTX export (table-visuals-ooxml.ts,
 * native shapes over the native table) and the preview (SlideTable.tsx) draw exactly what this returns (R8). Pure (R2).
 */
import type { Box } from "./draw-target";
import type { ColumnAlign } from "./md-table";
import type { TableBlock } from "./slide-schema";
import { cellAlign, computeNumericColumns, numberZoneIn, tableCellRects, tableFit, TABLE_CELL_IN, type CellAlign, type TableBox } from "./table-layout";
import { isAnchor, tableGrid } from "./table-merge";
import { accentOf, tableBorder, valueCells, type CellStyle } from "./table-highlight";
import { negativeOf, shadeColor, strongColor, type CellColor } from "./table-scale";
import { cellNumber, cellRating, hasRatings, saysNothing } from "./table-values";
import type { TableHeaderColors } from "./table-colors";

export type TableSource = Pick<TableBlock, "rows" | "header" | "align" | "highlights">;

const BAR_GAP_EM = 0.7; // number to bar
const BAR_EM = 0.95; // a bar's thickness, at most this share of the row:
const BAR_ROW = 0.55;
const DIMMED = 0.35; // how strong the bars beside a highlighted row stay (0..1 of the colour scale)
const AXIS_IN = 1 / 72;
const CIRCLE_EM = 1.75;
const CIRCLE_BESIDE_TEXT_EM = 1.3;
const CIRCLE_EDGE = 0.04; // least distance (in) between a circle and its cell's edge
/** The ring of a rating circle (pt). */
export const RING_PT = 1.25;

/** The columns (0-based) with in-row bars. */
export function barColumns(table: TableSource): number[] {
  const bars = (table.highlights ?? []).filter((h) => h.style === "bar").flatMap((h) => valueCells(table, h));
  return [...new Set(bars.filter((c) => c.value !== undefined).map((c) => c.c))].sort((a, b) => a - b);
}

/** Every column's alignment: as written; where nothing is written, a column of ratings or of shaded values is centred, and
 *  one with bars starts at the left, where its numbers are. The rest stays auto. */
export function tableAligns(table: TableSource): ColumnAlign[] {
  const { at, headerRows } = tableGrid(table.rows, table.header);
  const bars = barColumns(table);
  const rated = hasRatings(table.rows);
  const shaded = (table.highlights ?? []).filter((h) => h.style === "scale").flatMap((h) => valueCells(table, h)).filter((c) => c.value !== undefined);
  return at[0].map((_, c) => {
    const own = table.align?.[c] ?? "auto";
    if (own !== "auto") return own;
    if (bars.includes(c)) return "left";
    const texts = at.slice(headerRows).map((row, i) => ({ r: headerRows + i, text: row[c].text })).filter((x) => !saysNothing(x.text));
    if (texts.length === 0) return "auto";
    if (rated && texts.every((x) => cellRating(x.text)?.rest === "")) return "center";
    return texts.every((x) => shaded.some((s) => s.r === x.r && s.c === c)) ? "center" : "auto";
  });
}

/** How one cell's text is written: its side margins are in inches. */
export interface CellText { text: string; align: CellAlign; padL: number; padR: number }
/** One drawn thing: a bar, or a circle with `quarters` of it filled. Boxes in inches on the slide. */
export type TableShape =
  | { kind: "bar"; r: number; c: number; box: Box; color: CellColor }
  | { kind: "circle"; r: number; c: number; box: Box; quarters: number; color: CellColor; paper: CellColor };

export interface TableVisuals { cells: CellText[][]; shapes: TableShape[] }

export function tableVisuals(
  table: TableSource, box: TableBox & { x: number; y: number }, styles: CellStyle[][], head: TableHeaderColors, theme?: Readonly<Record<string, string>>,
): TableVisuals {
  const { rows, header } = table;
  const bars = barColumns(table);
  const sized = { ...box, bars };
  const grid = tableGrid(rows, header);
  const aligns = tableAligns(table);
  const numeric = computeNumericColumns(rows, header);
  const em = tableFit(rows, sized).fontPt / 72;
  const pad = TABLE_CELL_IN.padLR;
  const cells = grid.at.map((row, r) => row.map((cell, c): CellText => ({
    text: isAnchor(cell, r, c) ? cell.text : "", align: cellAlign(grid, cell, numeric, aligns), padL: pad, padR: pad,
  })));
  const rated = hasRatings(rows);
  if (bars.length === 0 && !rated) return { cells, shapes: [] };

  const rects = tableCellRects(rows, sized);
  const shapes: TableShape[] = [];
  const paper: CellColor = head.body ? { hex: head.body.fill, scheme: { val: head.body.fillScheme } } : { hex: "FFFFFF" };
  // One colour for all the bars of a line / all the circles, whatever band or highlight each lies on.
  const colorOn = (color: CellColor, on: readonly { r: number; c: number }[]) => strongColor(color, ...on.map(({ r, c }) => styles[r][c].fill.hex));

  // The numbers of a column with bars end at one line, right-aligned; the bars start behind it.
  const zone = new Map(bars.map((c) => [c, numberZoneIn(rows, c, em * 72)]));
  grid.at.forEach((row, r) => row.forEach((cell, c) => {
    if (!zone.has(c) || r < grid.headerRows || !isAnchor(cell, r, c) || cellNumber(cell.text) === undefined) return;
    cells[r][c] = { ...cells[r][c], align: "right", padR: Math.max(pad, rects[r][c].w - pad - zone.get(c)!) };
  }));
  const focus = new Map((table.highlights ?? []).filter((h) => !h.style && h.row !== undefined).map((h) => [h.row! - 1, h]));
  for (const h of (table.highlights ?? []).filter((x) => x.style === "bar")) {
    const values = valueCells(table, h).filter((v): v is typeof v & { value: number } => v.value !== undefined);
    if (values.length === 0) continue;
    const [lo, hi] = [Math.min(0, ...values.map((v) => v.value)), Math.max(0, ...values.map((v) => v.value))];
    const start = (v: { r: number; c: number }) => rects[v.r][v.c].x + pad + zone.get(v.c)! + BAR_GAP_EM * em;
    const room = Math.max(0, Math.min(...values.map((v) => rects[v.r][v.c].x + rects[v.r][v.c].w - pad - start(v))));
    const unit = hi > lo ? room / (hi - lo) : 0; // one length per unit over all the cells of the line
    const accent = accentOf(theme, h.color, head);
    const [color, negative] = [accent, negativeOf(accent)].map((c) => colorOn(c, values));
    // A highlighted row stands out in its bars too: they take its colour, and the other rows' bars step back.
    const inFocus = values.some((v) => v.value !== 0 && focus.has(v.r));
    const barColor = (r: number, below: boolean): CellColor => {
      const own = focus.get(r);
      if (own) return below ? negative : own.color ? colorOn(accentOf(theme, own.color, head), values) : color;
      return inFocus ? shadeColor(below ? negativeOf(accent) : accent, DIMMED, paper.hex) : below ? negative : color;
    };
    // With values on both sides of zero, a thin line down each column says where zero is.
    if (lo < 0 && hi > 0 && unit > 0) for (const c of new Set(values.map((v) => v.c))) {
      const own = values.filter((v) => v.c === c);
      const [top, end] = [rects[own[0].r][c], rects[own[own.length - 1].r][c]];
      shapes.push({ kind: "bar", r: own[0].r, c, box: { x: start(own[0]) - lo * unit - AXIS_IN / 2, y: top.y, w: AXIS_IN, h: end.y + end.h - top.y }, color: { hex: tableBorder(head) } });
    }
    for (const { r, c, value } of values) {
      if (value === 0 || unit === 0) continue;
      const { y, h: rowH } = rects[r][c];
      const height = Math.min(BAR_EM * em, BAR_ROW * rowH);
      const x = start({ r, c }) + (Math.min(0, value) - lo) * unit;
      shapes.push({ kind: "bar", r, c, box: { x, y: y + (rowH - height) / 2, w: Math.abs(value) * unit, h: height }, color: barColor(r, value < 0) });
    }
  }

  const ratings = rated ? grid.at.flatMap((row, r) => row.flatMap((cell, c) => {
    const rating = r >= grid.headerRows && isAnchor(cell, r, c) ? cellRating(cell.text) : undefined;
    return rating ? [{ r, c, rating }] : [];
  })) : [];
  const color = colorOn(accentOf(theme, "accent1", head), ratings);
  for (const { r, c, rating } of ratings) {
    const { x, y, w, h } = rects[r][c];
    const d = Math.min((rating.rest ? CIRCLE_BESIDE_TEXT_EM : CIRCLE_EM) * em, h - 2 * CIRCLE_EDGE, w - 2 * CIRCLE_EDGE);
    const align = rating.rest ? "left" : cells[r][c].align;
    const left = align === "center" ? x + (w - d) / 2 : align === "right" ? x + w - pad - d : x + pad;
    shapes.push({ kind: "circle", r, c, box: { x: left, y: y + (h - d) / 2, w: d, h: d }, quarters: rating.quarters, color, paper });
    cells[r][c] = { ...cells[r][c], text: rating.rest, align, padL: rating.rest ? pad + d + 0.4 * em : pad };
  }
  return { cells, shapes };
}
