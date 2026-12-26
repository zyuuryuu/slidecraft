/**
 * table-ooxml.ts — Render a TableBlock to a NATIVE PowerPoint table
 * (`<p:graphicFrame><a:tbl>`) placed at a placeholder's box. Editable in
 * PowerPoint, not an image. Self-contained INLINE styling (cell fills + borders),
 * so it needs no tableStyles part from the template. Pure logic (R2): no DOM/Tauri.
 */

import { cellAlign, computeColumnWidthsEmu, computeNumericColumns, tableFit, tableRowHeightsEmu, TABLE_CELL, type CellAlign, type TableBox } from "./table-layout";
import { isAnchor, isBandRow, tableGrid, type TableCell } from "./table-merge";
import { parseInline } from "./md-inline";
import { segmentToRun, type LinkResolver } from "./md-to-ooxml";
import { luminance } from "./ooxml-resolve";

const EMU = (inches: number) => Math.round(inches * 914400);

// Hex colours (no #). Header = the theme's accent1 / readable lt1 or dk1, bold (#869); body = white or banded / dark text.
const HEADER_FILL = "1E2761"; // テーマ色が読めない入力の従来色
const HEADER_TEXT = "FFFFFF";
const BODY_TEXT = "1E293B";
const BAND_FILL = "F1F4F9";
const BORDER = "C8D0DC";

/** 表のヘッダの色（#869）。PPTX はテーマ参照（fillScheme / textScheme があれば schemeClr）で書き、プレビューは
 *  fill / text の解決済みの色で描く（同じ関数・R8）。 */
export interface TableHeaderColors {
  fill: string;
  text: string;
  fillScheme?: "accent1";
  textScheme?: "lt1" | "dk1";
  /** 本文行の色（テーマの lt1 / dk1 から）。無ければ従来の白・縞・罫線。 */
  body?: { fill: string; text: string; band: string; border: string; fillScheme: "lt1"; textScheme: "dk1" };
}

/** a に b を t（0〜1）だけ混ぜた色。 */
export function mix(a: string, b: string, t: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(i, i + 2), 16);
  return [0, 2, 4].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, "0")).join("").toUpperCase();
}

const contrast = (a: string, b: string): number => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

/** 塗り＝テーマの accent1。文字＝lt1 が塗りに対し 4.5:1 以上なら lt1、そうでなければ lt1 と dk1 の比の高い方。
 *  accent1 が無い（テーマを読めない）ときは従来の紺／白。本文行は地＝lt1・文字＝dk1・縞＝dk1 を 6%・罫線＝22% 混ぜた色
 *  （暗い地のテンプレで白い表が浮かないように）。lt1 と dk1 の比が 4.5:1 未満なら本文行は従来の色。 */
export function tableHeaderColors(theme: Readonly<Record<string, string>> | undefined): TableHeaderColors {
  const fill = theme?.accent1;
  if (!fill) return { fill: HEADER_FILL, text: HEADER_TEXT };
  const lt1 = theme.lt1 ?? "FFFFFF";
  const dk1 = theme.dk1 ?? "000000";
  const useLt = contrast(fill, lt1) >= 4.5 || contrast(fill, lt1) >= contrast(fill, dk1);
  const head: TableHeaderColors = { fill, text: useLt ? lt1 : dk1, fillScheme: "accent1", textScheme: useLt ? "lt1" : "dk1" };
  if (!theme.lt1 || !theme.dk1 || contrast(lt1, dk1) < 4.5) return head;
  return { ...head, body: { fill: lt1, text: dk1, band: mix(lt1, dk1, 0.06), border: mix(lt1, dk1, 0.22), fillScheme: "lt1", textScheme: "dk1" } };
}

const LEGACY_HEADER: TableHeaderColors = { fill: HEADER_FILL, text: HEADER_TEXT };
const solid = (hex: string, scheme?: string) =>
  `<a:solidFill>${scheme ? `<a:schemeClr val="${scheme}"/>` : `<a:srgbClr val="${hex}"/>`}</a:solidFill>`;

function border(tag: string, color: string): string {
  return `<a:${tag} w="6350" cap="flat"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:${tag}>`;
}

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
function cellXml(text: string, isHeader: boolean, band: boolean, align: CellAlign, head: TableHeaderColors, sz: number, link?: LinkResolver, merge = ""): string {
  const b = head.body;
  const colorXml = isHeader ? solid(head.text, head.textScheme) : b ? solid(b.text, b.textScheme) : solid(BODY_TEXT);
  const fillXml = isHeader ? solid(head.fill, head.fillScheme)
    : b ? (band ? solid(b.band) : solid(b.fill, b.fillScheme)) : solid(band ? BAND_FILL : "FFFFFF");
  const line = b ? b.border : BORDER;
  const pPr = ALIGN_PPR[align];
  const style = {
    baseAttrs: [`lang="en-US"`, `sz="${sz}"`],
    bold: isHeader,
    fillXml: colorXml,
    link,
  };
  const run = text
    ? parseInline(text).map((seg) => segmentToRun(seg, style)).join("")
    : `<a:endParaRPr lang="en-US" sz="${sz}"/>`;
  return (
    `<a:tc${merge}><a:txBody><a:bodyPr/><a:lstStyle/><a:p>${pPr}${run}</a:p></a:txBody>` +
    `<a:tcPr marL="${TABLE_CELL.marLREmu}" marR="${TABLE_CELL.marLREmu}" marT="${TABLE_CELL.marTBEmu}" marB="${TABLE_CELL.marTBEmu}" anchor="ctr">` +
    border("lnL", line) + border("lnR", line) + border("lnT", line) + border("lnB", line) +
    `${fillXml}</a:tcPr></a:tc>`
  );
}

/** A native table graphicFrame for `rows` at `box` (inches), with shape id `id`. `link` wires cell
 *  hyperlinks to the slide's rels (hyperlink-rels.ts). */
export function tableGraphicFrameXml(
  rows: string[][],
  header: boolean,
  box: TableBox & { x: number; y: number },
  id: number,
  link?: LinkResolver,
  head: TableHeaderColors = LEGACY_HEADER, // #869: tableHeaderColors(template.themeColors)
): string {
  const colWidths = computeColumnWidthsEmu(rows, box.w);
  const numericCols = computeNumericColumns(rows, header);
  const fit = tableFit(rows, box);
  const rowH = tableRowHeightsEmu(rows, box, fit);
  const height = fit.roomy ? rowH.reduce((a, b) => a + b, 0) : EMU(box.h);
  const cellGrid = tableGrid(rows, header);
  const grid = colWidths.map((w) => `<a:gridCol w="${w}"/>`).join("");
  const trs = cellGrid.at
    .map((row, ri) => {
      // A covered position carries no text but the merged cell's own fill and borders (PowerPoint takes the
      // outer edges from them, and un-merging leaves matching cells).
      const cells = row.map((cell, ci) =>
        cellXml(isAnchor(cell, ri, ci) ? cell.text : "", cell.r < cellGrid.headerRows, isBandRow(cellGrid, cell.r),
          cellAlign(cellGrid, cell, numericCols), head, Math.round(fit.fontPt * 100), link, mergeAttrs(cell, ri, ci)),
      ).join("");
      return `<a:tr h="${rowH[ri]}">${cells}</a:tr>`;
    })
    .join("");
  return (
    `<p:graphicFrame>` +
    `<p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr>` +
    `<p:xfrm><a:off x="${EMU(box.x)}" y="${EMU(box.y)}"/><a:ext cx="${EMU(box.w)}" cy="${height}"/></p:xfrm>` +
    `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">` +
    `<a:tbl><a:tblPr firstRow="${header ? 1 : 0}"/><a:tblGrid>${grid}</a:tblGrid>${trs}</a:tbl>` +
    `</a:graphicData></a:graphic></p:graphicFrame>`
  );
}
