/**
 * SlideTable.tsx — a table of the slide preview: an HTML <table> at the placeholder box, matching the native table the export
 * writes. Column widths, alignment, row heights, colours and outlines all come from the engine functions
 * table-ooxml reads (R8), so the preview never drifts from the PPTX (#138, #443, #869, #949, ADR-0046, ADR-0050).
 */
import type { CSSProperties } from "react";
import type { TableBlock } from "../engine/slide-schema";
import type { PlaceholderStyle, ThemeFonts } from "../engine/template-loader";
import { parseInline } from "../engine/md-inline";
import { runFonts, tableFontFamily } from "../engine/cjk-class";
import { cellAlign, computeColumnWidthsEmu, computeNumericColumns, tableFit, tableRowHeightsEmu, TABLE_CELL_IN } from "../engine/table-layout";
import { isAnchor, tableGrid, type TableCell } from "../engine/table-merge";
import { tableHeaderColors } from "../engine/table-ooxml";
import { OUTLINE_PT, tableBorder, tableCellStyles, type CellStyle } from "../engine/table-highlight";
import { renderSegments } from "./inline-segments";
import { SLIDE_H, SLIDE_W } from "./slide-size";

/** A cell's inline markdown (#395 — same parser as the export's table-ooxml). A markup-free
 *  cell stays a bare text node, so existing tables' preview/HTML export markup is unchanged. */
function renderCell(cell: string, boldFamily?: string) {
  const segs = parseInline(cell);
  return segs.length === 1 && Object.keys(segs[0]).length === 1 ? cell : renderSegments(segs, boldFamily);
}

/** The emphasised sides of a (merged) cell; nothing for a cell without any. */
function outlineCss(styles: CellStyle[][], cell: TableCell, scale: number): CSSProperties {
  const line = (c: { hex: string } | undefined) => c && `${Math.max(2, OUTLINE_PT * (scale / 72))}px solid #${c.hex}`;
  const first = styles[cell.r][cell.c].outline;
  const last = styles[cell.r + cell.rowSpan - 1][cell.c + cell.colSpan - 1].outline;
  const css = { borderTop: line(first.t), borderLeft: line(first.l), borderBottom: line(last.b), borderRight: line(last.r) };
  return Object.fromEntries(Object.entries(css).filter(([, v]) => v));
}

interface SlideTableProps {
  table: TableBlock;
  box: PlaceholderStyle;
  scale: number;
  themeColors?: Record<string, string>;
  themeFonts?: ThemeFonts;
}

export default function SlideTable({ table: t, box: s, scale, themeColors, themeFonts }: SlideTableProps) {
  const colWidthsEmu = computeColumnWidthsEmu(t.rows, s.w);
  const totalEmu = colWidthsEmu.reduce((a, b) => a + b, 0);
  const numericCols = computeNumericColumns(t.rows, t.header);
  const head = tableHeaderColors(themeColors);
  const grid = tableGrid(t.rows, t.header);
  const styles = tableCellStyles(t, grid, head, t.highlights, themeColors);
  const tFit = tableFit(t.rows, s);
  const boldFamily = runFonts({ style: themeFonts ? { fontName: "+mn-lt", eaFontName: themeFonts.minorEa } : s }, themeFonts).bold?.css; // real-bold
  const rowPx = tableRowHeightsEmu(t.rows, s, tFit).map((h) => (h / 914400) * scale); // the export's <a:tr h>
  return (
    <div
      style={{
        position: "absolute",
        left: `${(s.x / SLIDE_W) * 100}%`,
        top: `${(s.y / SLIDE_H) * 100}%`,
        width: `${(s.w / SLIDE_W) * 100}%`,
        height: `${(s.h / SLIDE_H) * 100}%`,
        // Not clipped: PowerPoint grows a row past its floor and the table runs below the box
        // (table-overflow warns) — the preview shows the same instead of hiding the last rows.
        overflow: "visible",
      }}
    >
      {/* pt → px is pt × scale/72 (like font sizes); in → px is in × scale. */}
      <table
        style={{
          width: "100%",
          borderCollapse: "collapse",
          fontFamily: tableFontFamily(s, themeFonts), // #969: the page's font otherwise
          fontSize: tFit.fontPt * (scale / 72),
          lineHeight: TABLE_CELL_IN.lineSpacing,
          tableLayout: "fixed",
        }}
      >
        <colgroup>
          {colWidthsEmu.map((w, ci) => (
            <col key={ci} style={{ width: `${(w / totalEmu) * 100}%` }} />
          ))}
        </colgroup>
        <tbody>
          {grid.at.map((row, ri) => (
            <tr key={ri} style={{ height: `${rowPx[ri]}px` }}>
              {row.map((cell, ci) => isAnchor(cell, ri, ci) && (
                <td
                  key={ci}
                  colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
                  rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                  style={{
                    borderTop: `1px solid #${tableBorder(head)}`, // rules between rows only, as in the export
                    borderBottom: `1px solid #${tableBorder(head)}`,
                    ...outlineCss(styles, cell, scale),
                    padding: `${TABLE_CELL_IN.padTB * scale}px ${TABLE_CELL_IN.padLR * scale}px`,
                    background: `#${styles[ri][ci].fill.hex}`,
                    color: `#${styles[ri][ci].text.hex}`,
                    fontWeight: ri < grid.headerRows ? 700 : 400,
                    ...(ri < grid.headerRows && boldFamily ? { fontFamily: boldFamily } : {}),
                    textAlign: cellAlign(grid, cell, numericCols, t.align),
                    wordBreak: "break-word",
                  }}
                >
                  {renderCell(cell.text, boldFamily)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
