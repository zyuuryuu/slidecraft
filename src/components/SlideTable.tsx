/**
 * SlideTable.tsx — a table of the slide preview: an HTML <table> at the placeholder box, matching the native table the export
 * writes. Column widths, alignment, row heights, colours and outlines all come from the engine functions
 * table-ooxml reads (R8), so the preview never drifts from the PPTX (#138, #443, #869, #949, ADR-0046, ADR-0050).
 */
import { Fragment, type CSSProperties } from "react";
import type { TableBlock } from "../engine/slide-schema";
import type { PlaceholderStyle, ThemeFonts } from "../engine/template-loader";
import { inlineLines } from "../engine/md-inline";
import { runFonts, tableFontFamily } from "../engine/cjk-class";
import { resolveFontToken } from "../engine/master-remake";
import { computeColumnWidthsEmu, tableFit, tableRowHeightsEmu, TABLE_CELL_IN } from "../engine/table-layout";
import { isAnchor, tableGrid, type TableCell } from "../engine/table-merge";
import { tableHeaderColors } from "../engine/table-ooxml";
import { OUTLINE_PT, tableBorder, tableCellStyles, type CellStyle } from "../engine/table-highlight";
import { barColumns, filledPart, RING_PT, tableVisuals, type TableShape } from "../engine/table-visuals";
import { SIGN, tableSign } from "../engine/real-bold";
import { renderSegments } from "./inline-segments";
import { SLIDE_H, SLIDE_W } from "./slide-size";

/** A cell's inline markdown (#395 — same parser as the export's table-ooxml). A markup-free
 *  cell stays a bare text node, so existing tables' preview/HTML export markup is unchanged. */
function renderCell(cell: string, boldFamily?: string, signCss?: (bold: boolean) => CSSProperties | undefined) {
  const lines = inlineLines(cell);
  const line = (segs: (typeof lines)[number]) => (segs.length === 1 && Object.keys(segs[0]).length === 1 && !(signCss?.(false) && segs[0].text.includes(SIGN)) ? segs[0].text : renderSegments(segs, boldFamily, signCss));
  return lines.length === 1 ? line(lines[0]) : lines.map((segs, i) => <Fragment key={i}>{i > 0 && <br />}{line(segs)}</Fragment>); // #1216
}

/** The emphasised sides of a (merged) cell; nothing for a cell without any. */
function outlineCss(styles: CellStyle[][], cell: TableCell, scale: number): CSSProperties {
  const line = (c: { hex: string } | undefined) => c && `${Math.max(2, OUTLINE_PT * (scale / 72))}px solid #${c.hex}`;
  const first = styles[cell.r][cell.c].outline;
  const last = styles[cell.r + cell.rowSpan - 1][cell.c + cell.colSpan - 1].outline;
  const css = { borderTop: line(first.t), borderLeft: line(first.l), borderBottom: line(last.b), borderRight: line(last.r) };
  return Object.fromEntries(Object.entries(css).filter(([, v]) => v));
}

/** The bars and rating circles over the cells, in inches from the table's corner: the shapes the export writes. */
function TableShapes({ shapes, box, scale, font }: { shapes: TableShape[]; box: PlaceholderStyle; scale: number; font: CSSProperties["fontFamily"] }) {
  return (
    <svg data-table-shapes="" aria-hidden="true" width={box.w * scale} height={box.h * scale} viewBox={`0 0 ${box.w} ${box.h}`} style={{ position: "absolute", left: 0, top: 0, overflow: "visible", fontFamily: font, pointerEvents: "none" }}>
      {shapes.map((s, i) => {
        const [x, y] = [s.box.x - box.x, s.box.y - box.y];
        const color = `#${s.color.hex}`;
        if (s.kind === "bar") {
          const bar = <rect key={i} x={x} y={y} width={s.box.w} height={s.box.h} fill={color} />;
          return !s.label ? bar : (
            <Fragment key={i}>
              {bar}
              <text x={x + s.box.w / 2} y={y + s.box.h / 2} dy="0.35em" textAnchor="middle" fontSize={s.label.pt / 72} fontWeight={s.label.bold ? 700 : 400} fill={`#${s.label.color.hex}`}>{s.label.text}</text>
            </Fragment>
          );
        }
        const r = s.box.w / 2;
        const [cx, cy] = [x + r, y + r];
        return (
          <g key={i} data-rating={s.quarters}>
            <circle cx={cx} cy={cy} r={r} fill={s.quarters === 4 ? color : `#${s.paper.hex}`} stroke={color} strokeWidth={RING_PT / 72} />
            {s.quarters > 0 && s.quarters < 4 && <path fill={color} d={filledPart(cx, cy, r, s.quarters)} />}
          </g>
        );
      })}
    </svg>
  );
}

function cellPadding({ padL, padR }: { padL: number; padR: number }, scale: number): string {
  const tb = `${TABLE_CELL_IN.padTB * scale}px`;
  return padL === padR ? `${tb} ${padR * scale}px` : `${tb} ${padR * scale}px ${tb} ${padL * scale}px`;
}

interface SlideTableProps {
  table: TableBlock;
  box: PlaceholderStyle;
  scale: number;
  themeColors?: Record<string, string>;
  themeFonts?: ThemeFonts;
}

export default function SlideTable({ table: t, box: s, scale, themeColors, themeFonts }: SlideTableProps) {
  const box = { ...s, bars: barColumns(t) };
  const tFit = tableFit(t.rows, box);
  const colWidthsEmu = computeColumnWidthsEmu(t.rows, s.w, box.bars, tFit.fontPt);
  const totalEmu = colWidthsEmu.reduce((a, b) => a + b, 0);
  const head = tableHeaderColors(themeColors);
  const grid = tableGrid(t.rows, t.header);
  const styles = tableCellStyles(t, grid, head, t.highlights, themeColors);
  const { cells, shapes } = tableVisuals(t, box, styles, head, themeColors);
  const own = themeFonts ? { fontName: "+mn-lt", eaFontName: themeFonts.minorEa } : s;
  const boldFamily = runFonts({ style: own }, themeFonts).bold?.css; // real-bold
  const signCss = (bold: boolean): CSSProperties | undefined => {
    const sign = tableSign(resolveFontToken(own.fontName, themeFonts), bold);
    return sign && (sign.face ? { fontFamily: sign.face } : { letterSpacing: `${sign.space}em` });
  };
  const rowPx = tableRowHeightsEmu(t.rows, box, tFit).map((h) => (h / 914400) * scale); // the export's <a:tr h>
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
                    padding: cellPadding(cells[ri][ci], scale),
                    ...(cells[ri][ci].padR > TABLE_CELL_IN.padLR && { whiteSpace: "nowrap" }), // a number beside its bar: a thumbnail's rounding must not break it
                    background: `#${styles[ri][ci].fill.hex}`,
                    color: `#${styles[ri][ci].text.hex}`,
                    fontWeight: ri < grid.headerRows ? 700 : 400,
                    ...(ri < grid.headerRows && boldFamily ? { fontFamily: boldFamily } : {}),
                    textAlign: cells[ri][ci].align,
                    wordBreak: "break-word",
                  }}
                >
                  {renderCell(cells[ri][ci].text, boldFamily, (bold) => signCss(bold || ri < grid.headerRows))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {shapes.length > 0 && <TableShapes shapes={shapes} box={s} scale={scale} font={tableFontFamily(s, themeFonts)} />}
    </div>
  );
}
