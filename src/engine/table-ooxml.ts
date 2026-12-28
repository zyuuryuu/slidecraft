/**
 * table-ooxml.ts — Render a TableBlock to a NATIVE PowerPoint table
 * (`<p:graphicFrame><a:tbl>`) placed at a placeholder's box. Editable in
 * PowerPoint, not an image. Self-contained INLINE styling (cell fills + borders),
 * so it needs no tableStyles part from the template. Pure logic (R2): no DOM/Tauri.
 */

import { computeColumnWidthsEmu, tableFit, tableRowHeightsEmu, TABLE_CELL, type CellAlign, type TableBox } from "./table-layout";
import { tableGrid, type TableCell } from "./table-merge";
import { inlineLines } from "./md-inline";
import { BODY_FONT_XML, segmentToRun, type LinkResolver } from "./md-to-ooxml";
import type { ColumnAlign } from "./md-table";
import type { SchemeSpec } from "./layout-block-color";
import { langAttr } from "./text-lang";
import { tableHeaderColors, type TableHeaderColors } from "./table-colors";
import { OUTLINE_PT, tableBorder, tableCellStyles, type CellColor, type CellStyle, type TableHighlight } from "./table-highlight";
import { barColumns, tableVisuals, type CellText, type TableShape, type TableSource } from "./table-visuals";

export { mix, tableHeaderColors, type TableHeaderColors } from "./table-colors";

const EMU = (inches: number) => Math.round(inches * 914400);

const LEGACY_HEADER: TableHeaderColors = tableHeaderColors(undefined);

function schemeXml(s: SchemeSpec): string {
  const pct = (v: number) => Math.round(v * 100000);
  const mods = (s.lumMod !== undefined ? `<a:lumMod val="${pct(s.lumMod)}"/>` : "") + (s.lumOff ? `<a:lumOff val="${pct(s.lumOff)}"/>` : "");
  return mods ? `<a:schemeClr val="${s.val}">${mods}</a:schemeClr>` : `<a:schemeClr val="${s.val}"/>`;
}
export const solidFillXml = (c: CellColor): string => `<a:solidFill>${c.scheme ? schemeXml(c.scheme) : `<a:srgbClr val="${c.hex}"/>`}</a:solidFill>`;

/** One side of a cell: the emphasis outline, else the table's thin line. */
function border(tag: string, thin: string, outline?: CellColor): string {
  return `<a:${tag} w="${outline ? OUTLINE_PT * 12700 : 6350}" cap="flat">${solidFillXml(outline ?? { hex: thin })}</a:${tag}>`;
}

/** The left and right sides carry no thin line: rows are read across, and the rules between them are enough. */
const sideBorder = (tag: string, outline?: CellColor): string => (outline ? border(tag, "", outline) : `<a:${tag} w="0"><a:noFill/></a:${tag}>`);

const ALIGN_PPR: Record<CellAlign, string> = { left: "", center: `<a:pPr algn="ctr"/>`, right: `<a:pPr algn="r"/>` };

/** The merge attributes of position (r, c), as PowerPoint writes them (ECMA-376 §21.1.3.16): spans on the
 *  first cell, hMerge / vMerge on the covered ones (which repeat the span of the other direction). */
function mergeAttrs(cell: TableCell, r: number, c: number): string {
  const left = c === cell.c;
  const top = r === cell.r;
  return (top && cell.rowSpan > 1 ? ` rowSpan="${cell.rowSpan}"` : "") + (left && cell.colSpan > 1 ? ` gridSpan="${cell.colSpan}"` : "") +
    (left ? "" : ` hMerge="1"`) + (top ? "" : ` vMerge="1"`);
}

/** A cell's text runs through the shared inline parser (#395, R8 — md-inline.ts): `rows` keep the
 *  markdown source, formatting is applied here at render time, so no schema change and a trivially
 *  stable round-trip. A markup-free cell yields ONE plain segment → the same single run as before. */
function cellXml({ text, align, padL, padR }: CellText, isHeader: boolean, look: CellStyle, thin: string, sz: number, link?: LinkResolver, merge = ""): string {
  const pPr = ALIGN_PPR[align];
  const style = {
    baseAttrs: [langAttr(text), `sz="${sz}"`],
    bold: isHeader,
    fillXml: solidFillXml(look.text),
    fontXml: BODY_FONT_XML,
    link,
  };
  const run = text
    ? inlineLines(text).map((line) => line.map((seg) => segmentToRun(seg, style)).join("")).join(`<a:br><a:rPr ${langAttr(text)} sz="${sz}"/></a:br>`)
    : `<a:endParaRPr lang="en-US" sz="${sz}"/>`;
  return (
    `<a:tc${merge}><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${pPr}${run}</a:p></a:txBody>` +
    `<a:tcPr marL="${EMU(padL)}" marR="${EMU(padR)}" marT="${TABLE_CELL.marTBEmu}" marB="${TABLE_CELL.marTBEmu}" anchor="ctr">` +
    sideBorder("lnL", look.outline.l) + sideBorder("lnR", look.outline.r) + border("lnT", thin, look.outline.t) + border("lnB", thin, look.outline.b) +
    `${solidFillXml(look.fill)}</a:tcPr></a:tc>`
  );
}

/** What the author asked for beyond the texts: the columns' alignment and the emphasised cells. `theme` = the
 *  template's colours, which the emphasis is taken from. */
export interface TableLook { align?: readonly ColumnAlign[]; highlights?: readonly TableHighlight[]; theme?: Readonly<Record<string, string>> }

/** The table frame alone (tableXml), for a table given as its parts. */
export function tableGraphicFrameXml(
  rows: string[][],
  header: boolean,
  box: TableBox & { x: number; y: number },
  id: number,
  link?: LinkResolver,
  head: TableHeaderColors = LEGACY_HEADER, // #869: tableHeaderColors(template.themeColors)
  look: TableLook = {},
): string {
  return tableXml({ rows, header, align: look.align && [...look.align], highlights: look.highlights && [...look.highlights] }, box, id, link, head, look.theme).xml;
}

/** A native table graphicFrame for `table` at `at` (inches), with shape id `id`, and the shapes to draw over it (table-visuals).
 *  `link` wires cell hyperlinks to the slide's rels (hyperlink-rels.ts). */
export function tableXml(
  table: TableSource, at: TableBox & { x: number; y: number }, id: number, link?: LinkResolver,
  head: TableHeaderColors = LEGACY_HEADER, theme?: Readonly<Record<string, string>>,
): { xml: string; shapes: TableShape[] } {
  const { rows, header } = table;
  const box = { ...at, bars: barColumns(table) };
  const fit = tableFit(rows, box);
  const colWidths = computeColumnWidthsEmu(rows, box.w, box.bars, fit.fontPt);
  const numericCols = computeNumericColumns(rows, header);
  const rowH = tableRowHeightsEmu(rows, box, fit);
  const height = fit.roomy ? rowH.reduce((a, b) => a + b, 0) : EMU(box.h);
  const cellGrid = tableGrid(rows, header);
  const styles = tableCellStyles(table, cellGrid, head, table.highlights, theme);
  const { cells: texts, shapes } = tableVisuals(table, box, styles, head, theme);
  const grid = colWidths.map((w) => `<a:gridCol w="${w}"/>`).join("");
  const trs = cellGrid.at
    .map((row, ri) => {
      // A covered position carries no text but the merged cell's own fill and borders (PowerPoint takes the
      // outer edges from them, and un-merging leaves matching cells).
      const cells = row.map((cell, ci) =>
        cellXml(texts[ri][ci], cell.r < cellGrid.headerRows, styles[ri][ci], tableBorder(head), Math.round(fit.fontPt * 100), link, mergeAttrs(cell, ri, ci)),
      ).join("");
      return `<a:tr h="${rowH[ri]}">${cells}</a:tr>`;
    })
    .join("");
  const xml =
    `<p:graphicFrame>` +
    `<p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
    `<p:xfrm><a:off x="${EMU(box.x)}" y="${EMU(box.y)}"/><a:ext cx="${EMU(box.w)}" cy="${height}"/></p:xfrm>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">` +
    `<a:tbl><a:tblPr firstRow="${header ? 1 : 0}"/><a:tblGrid>${grid}</a:tblGrid>${trs}</a:tbl>` +
    `</a:graphicData></a:graphic></p:graphicFrame>`;
  return { xml, shapes };
}
