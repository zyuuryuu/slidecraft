/**
 * table-visuals.ts — what a table draws over its cells (ADR-0052): a bar beside each number of a
 * `<!-- highlight: col=3 bar -->`, and a partly filled circle for each rating written as ○◔◑◕●. Also how the cells make
 * room for them: their alignment, their side margins and the text left to write. The PPTX export (table-visuals-ooxml.ts,
 * native shapes over the native table) and the preview (SlideTable.tsx) draw exactly what this returns (R8). Pure (R2).
 */
import { estTextWidth, type Box } from "./draw-target";
import type { ColumnAlign } from "./md-table";
import type { TableBlock } from "./slide-schema";
import { cellAlign, computeNumericColumns, numberZoneIn, tableCellRects, tableFit, TABLE_CELL_IN, type CellAlign, type TableBox } from "./table-layout";
import { opinionColors } from "./opinion-colors";
import { RATED_CIRCLE_EM, RATED_GAP_EM } from "./table-measure";
import { isAnchor, tableGrid } from "./table-merge";
import { phrasedCell } from "./table-phrases";
import { accentOf, tableBorder, amountAccent, tableCellStyles, valueCells, valueColor, type CellStyle } from "./table-highlight";
import { directionColors, judgedOn, quietColor, shadeColor, strongColor, textOn, type CellColor } from "./table-scale";
import { cellNumber, cellRating, cellShares, hasRatings, saysNothing, shareNames } from "./table-values";
import { BODY_TEXT, tableHeaderColors, type TableHeaderColors } from "./table-colors";

export type TableSource = Pick<TableBlock, "rows" | "header" | "align" | "highlights">;

const BAR_GAP_EM = 0.7; // number to bar
const BAR_EM = 0.95; // a bar's thickness, at most this share of the row:
const BAR_ROW = 0.55;
const PALEST_SHARE = 0.18; // the last share must still show on a banded row
const SHARE_ROW = 0.7;
const KEY_GAP = 0.05; // between the names of the shares (in)
const KEY_EDGE = 0.035; // the plate around them, above and below (in)
const SMALLEST_LABEL = 7; // pt
const AXIS_IN = 1 / 72;
const CIRCLE_EM = 1.75;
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

/** Text inside a bar: an amount in its share, or a share's name in the header. */
export interface ShapeLabel { text: string; pt: number; color: CellColor; bold: boolean }

/** How one cell's text is written: its side margins are in inches. */
export interface CellText { text: string; align: CellAlign; padL: number; padR: number }
/** One drawn thing: a bar, or a circle with `quarters` of it filled. Boxes in inches on the slide. */
export type TableShape =
  | { kind: "bar"; r: number; c: number; box: Box; color: CellColor; label?: ShapeLabel }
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
  const rects = tableCellRects(rows, sized);
  const drawn = bars.length > 0 || rated;
  const done = (shapes: TableShape[]): TableVisuals => ({
    shapes,
    cells: cells.map((row, r) => row.map((t, c) => {
      const room = Math.floor((rects[r][c].h - 2 * TABLE_CELL_IN.padTB) / (em * TABLE_CELL_IN.lineSpacing) + 1e-6);
      return { ...t, text: phrasedCell(t.text, (rects[r][c].w - t.padL - t.padR) * 72, em * 72, room, drawn) };
    })),
  });
  if (!drawn) return done([]);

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
  const ink: CellColor = head.body ? { hex: head.body.text, scheme: { val: head.body.textScheme } } : { hex: BODY_TEXT };
  /** Bars split into shares (`61 / 27 / 12`): the longest is as wide as the column, the amounts are written in the shares,
   *  and a header with as many names becomes the key. */
  function shareBars(all: readonly { r: number; c: number; text: string; value: number }[], h: NonNullable<TableSource["highlights"]>[number]) {
    const own = all.flatMap((v) => { const parts = cellShares(v.text); return parts ? [{ ...v, parts }] : []; });
    if (own.length === 0) return;
    const n = Math.max(...own.map((v) => v.parts.length));
    const unit = Math.min(...own.map((v) => rects[v.r][v.c].w - 2 * pad)) / Math.max(...own.map((v) => v.value));
    const accent = valueColor(table, theme, h, head);
    const named = shareNames(grid.at[grid.headerRows - 1]?.[own[0].c].text ?? "");
    // A colour the line names is the author's choice for all the parts: no green or red beside it.
    const opinions = h.color || named.length !== n ? undefined : opinionColors(named, paper.hex);
    const colors: CellColor[] = opinions?.map((hex) => ({ hex })) ?? Array.from({ length: n }, (_, i) => shadeColor(accent, 1 - (i / (n - 1)) * (1 - PALEST_SHARE), paper.hex));
    const label = (text: string, color: CellColor, w: number, bold: boolean): { label: ShapeLabel } | undefined => {
      const pt = Math.min(em * 72, (w * 72) / estTextWidth(text, 1.05));
      return pt >= SMALLEST_LABEL ? { label: { text, pt: Math.floor(pt * 2) / 2, color: textOn(color.hex, ink, paper), bold } } : undefined;
    };
    for (const v of own) {
      const { x, y, h: rowH } = rects[v.r][v.c];
      const height = Math.min(1.5 * em, SHARE_ROW * rowH);
      let at = x + pad;
      v.parts.forEach((p, i) => {
        const w = p.value * unit;
        if (w > 0) shapes.push({ kind: "bar", r: v.r, c: v.c, box: { x: at, y: y + (rowH - height) / 2, w, h: height }, color: colors[i], ...label(p.text, colors[i], w, false) });
        at += w;
      });
      cells[v.r][v.c] = { ...cells[v.r][v.c], text: "" };
    }
    for (const c of new Set(own.map((v) => v.c))) {
      const r = grid.headerRows - 1;
      const cell = grid.at[r]?.[c];
      const names = cell && cell.colSpan === 1 ? shareNames(cell.text) : [];
      if (names.length !== n) continue;
      const box = rects[r][c];
      const widths = names.map((t) => estTextWidth(t, em) + 0.8 * em);
      const fit = Math.min(1, (box.w - 2 * pad - (n - 1) * KEY_GAP) / widths.reduce((a, b) => a + b, 0));
      const height = Math.min(1.5 * em, SHARE_ROW * box.h);
      let at = box.x + pad;
      // On a plate of the rows' own colour: one of the shares has the header's colour and would vanish on it.
      const wide = widths.reduce((a, b) => a + b, 0) * fit + (n - 1) * KEY_GAP;
      shapes.push({ kind: "bar", r, c, box: { x: at - KEY_GAP, y: box.y + (box.h - height) / 2 - KEY_EDGE, w: wide + 2 * KEY_GAP, h: height + 2 * KEY_EDGE }, color: paper });
      names.forEach((name, i) => {
        const w = widths[i] * fit;
        shapes.push({ kind: "bar", r, c, box: { x: at, y: box.y + (box.h - height) / 2, w, h: height }, color: colors[i], ...label(name, colors[i], w, true) });
        at += w + KEY_GAP;
      });
      cells[cell.r][c] = { ...cells[cell.r][c], text: "" };
    }
  }

  const focus = new Map((table.highlights ?? []).filter((h) => !h.style && h.row !== undefined).map((h) => [h.row! - 1, h]));
  for (const h of (table.highlights ?? []).filter((x) => x.style === "bar")) {
    const all = valueCells(table, h).filter((v): v is typeof v & { value: number } => v.value !== undefined);
    shareBars(all, h);
    const values = all.filter((v) => cellNumber(v.text) !== undefined);
    if (values.length === 0) continue;
    const [lo, hi] = [Math.min(0, ...values.map((v) => v.value)), Math.max(0, ...values.map((v) => v.value))];
    const start = (v: { r: number; c: number }) => rects[v.r][v.c].x + pad + zone.get(v.c)! + BAR_GAP_EM * em;
    const room = Math.max(0, Math.min(...values.map((v) => rects[v.r][v.c].x + rects[v.r][v.c].w - pad - start(v))));
    const unit = hi > lo ? room / (hi - lo) : 0; // one length per unit over all the cells of the line
    const inFocus = values.some((v) => v.value !== 0 && focus.has(v.r));
    const others = inFocus ? values.filter((v) => !focus.has(v.r)) : [];
    // Green and red are chosen for the plain rows: a highlighted row's fill would push them towards white.
    const plain = (others.length > 0 ? others : values).map((v) => styles[v.r][v.c].fill.hex);
    const { above, below, fixed } = directionColors(valueColor(table, theme, h, head), h.color !== undefined, h.good, values, plain);
    const [color, negative] = [above, below].map((c) => (fixed ? c : colorOn(c, values)));
    // A highlighted row stands out in its bars too: they take its colour (green and red stay), and the other rows' bars step back.
    const barColor = (r: number, c: number, minus: boolean): CellColor => {
      const own = focus.get(r);
      if (own && fixed) return judgedOn(minus ? below : above, styles[r][c].fill.hex);
      if (own) return minus ? negative : own.color ? colorOn(accentOf(theme, own.color, head), values) : color;
      return inFocus ? quietColor(minus ? below : above, fixed, ...plain) : minus ? negative : color;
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
      shapes.push({ kind: "bar", r, c, box: { x, y: y + (rowH - height) / 2, w: Math.abs(value) * unit, h: height }, color: barColor(r, c, value < 0) });
    }
  }

  const ratings = rated ? grid.at.flatMap((row, r) => row.flatMap((cell, c) => {
    const rating = r >= grid.headerRows && isAnchor(cell, r, c) ? cellRating(cell.text) : undefined;
    return rating ? [{ r, c, rating }] : [];
  })) : [];
  const color = colorOn(amountAccent(theme, undefined, head), ratings);
  for (const { r, c, rating } of ratings) {
    const { x, y, w, h } = rects[r][c];
    const d = Math.min((rating.rest ? RATED_CIRCLE_EM : CIRCLE_EM) * em, h - 2 * CIRCLE_EDGE, w - 2 * CIRCLE_EDGE);
    const align = rating.rest ? "left" : cells[r][c].align;
    const left = align === "center" ? x + (w - d) / 2 : align === "right" ? x + w - pad - d : x + pad;
    shapes.push({ kind: "circle", r, c, box: { x: left, y: y + (h - d) / 2, w: d, h: d }, quarters: rating.quarters, color, paper });
    cells[r][c] = { ...cells[r][c], text: rating.rest, align, padL: rating.rest ? pad + d + RATED_GAP_EM * em : pad };
  }
  return done(shapes);
}

/** Never-silent: the shares too narrow for their amount (drawn without it), or none. */
export function shareIssues(table: TableSource, box: (TableBox & { x: number; y: number }) | undefined): { id: "table-highlight-invalid"; message: string }[] {
  if (!box || !(table.highlights ?? []).some((h) => h.style === "bar")) return [];
  const head = tableHeaderColors(undefined);
  const { shapes } = tableVisuals(table, box, tableCellStyles(table, tableGrid(table.rows, table.header), head), head);
  const bare = shapes.filter((s) => s.kind === "bar" && !s.label && cellShares(table.rows[s.r]?.[s.c] ?? ""));
  if (bare.length === 0) return [];
  const where = [...new Set(bare.map((s) => `${s.r + 1} 行 ${s.c + 1} 列`))].slice(0, 5).join("、");
  return [{ id: "table-highlight-invalid", message: `割合の棒（${where}）に、幅が狭くて数字を書けない部分があります。棒は描かれますが、数字は出ません。列を減らして棒の幅を広げるか、小さい項目をまとめてください` }];
}

/** The SVG path of the filled part, clockwise from 12 o'clock; `quarters` = 1..3. */
export function filledPart(cx: number, cy: number, r: number, quarters: number): string {
  const a = (quarters / 4) * 2 * Math.PI;
  return `M${cx} ${cy}V${cy - r}A${r} ${r} 0 ${quarters > 2 ? 1 : 0} 1 ${cx + r * Math.sin(a)} ${cy - r * Math.cos(a)}Z`;
}
