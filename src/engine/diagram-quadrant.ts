/**
 * diagram-quadrant.ts — Quadrant-chart layout + painter (a "second engine" like
 * diagram-timeline). A 2x2 matrix: a square split by a centre cross into four
 * labelled quadrants (q1=top-right … q4=bottom-right), x/y axis labels, and
 * plotted points at normalised [0,1] coordinates. Rendered via the shared
 * DrawTarget → native PPTX shapes + preview SVG (WYSIWYG), not a Mermaid image.
 *
 * Pure logic (R2): no DOM / Tauri.
 */

import type { DiagramSpec } from "./schema";
import { type AreaKey, areaAt, quadrantPaint } from "./quadrant-data";
import { QuadrantSchema } from "./schema-charts";
import { type ThemeConfig, bareTextColor, figureColorsOf } from "./theme";
import { chartLayoutSize, estTextWidth, wrapToWidth, type Box, type DrawTarget } from "./draw-target";
import { phraseLines } from "./phrase-break";
import { textRoom } from "./figure-text";
import { LABEL_ALIGN, placePointLabels, type PointLabel } from "./point-labels";
import { SLIDE_W, SLIDE_H } from "./layout-engine";

export interface QuadrantLayout {
  x0: number;
  y0: number;
  size: number;
  /** Width of the column with the y-axis' names, left of the square. */
  yNameW: number;
  /** `at`: where the name is written (point-labels): beside the dot, clear of the centre lines, the quadrants' names and
   *  the other points. */
  points: { px: number; py: number; label: string; at: PointLabel }[];
  /** The quadrants' names as they are drawn, one size for all: `box` holds exactly the written lines. */
  names: { key: AreaKey; lines: string[]; box: Box }[];
  namePt: number;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

const MIN_SIZE = 2; // the smallest square (inches)
const POINT_PT = 9;
const POINT_H = 0.18; // a line of POINT_PT
const DOT_R = 0.07;
const NAME_PT = 11;
const NAME_MIN_PT = 9; // a name shrinks to this before it takes a second line
const NAME_SPARE = 1.12; // bold text, in a typeface that may be wider than the estimate
const NAME_TIGHT = 1.02; // at the smallest size, in a small figure: a second line would lie on the points
const LINE_ROOM = 0.06; // a name keeps half of this from a centre line

/** @param region the region the chart will be fitted into (inches): laid out for that size, so its text is readable
 *    there (figure-text). Omitted → the full-slide layout. */
export function computeQuadrantLayout(spec: DiagramSpec, contentTop: number, region?: { w: number; h: number }): QuadrantLayout {
  const fullSize = Math.max(MIN_SIZE, Math.min(SLIDE_H - contentTop - 1.0, 4.8));
  const q = spec.quadrant;
  const yNameW = region ? Math.min(1.5, Math.max(0.3, ...[q?.yLow, q?.yHigh].map((t) => (t ? estTextWidth(t, 10) / 72 + 0.05 : 0)))) : 0.68;
  const [extraW, extraH] = [yNameW + 0.2, 0.65]; // what the bounds below add to the square
  const box = region && chartLayoutSize(textRoom(region), { w: MIN_SIZE + extraW, h: MIN_SIZE + extraH }, { minX: 0, minY: 0, maxX: fullSize + 0.88, maxY: fullSize + extraH });
  const size = box ? Math.min(fullSize, box.w - extraW, box.h - extraH) : fullSize;
  const totalH = size + 0.45; // chart + x-axis label band
  const avail = SLIDE_H - contentTop - 0.3;
  const y0 = contentTop + Math.max(0, (avail - totalH) / 2);
  const x0 = (SLIDE_W - size) / 2 + 0.3; // shift right to leave room for y-axis labels

  const dots = (q?.points ?? []).map((p) => ({ x: x0 + clamp01(p.x) * size, y: y0 + (1 - clamp01(p.y)) * size, label: p.label, area: areaAt(clamp01(p.x), clamp01(p.y)) })); // y inverted: 1 = top
  const half = size / 2;
  const { names, namePt } = placeNames({ x0, y0, size }, q);
  const lines: Box[] = [{ x: x0 + half - LINE_ROOM / 2, y: y0, w: LINE_ROOM, h: size }, { x: x0, y: y0 + half - LINE_ROOM / 2, w: size, h: LINE_ROOM }];
  const cells = quadrantCells({ x0, y0, size }, q);
  const home = (area: AreaKey): Box => { const { x, y } = cells.find((c) => c.key === area)!; return { x, y, w: half, h: half }; }; // over the line, a name would say another quadrant
  const at = placePointLabels(dots.map((d) => ({ x: d.x, y: d.y, r: DOT_R, home: home(d.area), label: { w: estTextWidth(d.label, POINT_PT) / 72 + 0.06, h: POINT_H } })), [...lines, ...names.map((n) => n.box)], { x: x0, y: y0, w: size, h: size }, true);
  const points = dots.map((d, i) => ({ px: d.x, py: d.y, label: d.label, at: at[i]! }));

  return {
    x0, y0, size, yNameW, points, names, namePt,
    bbox: { minX: x0 - yNameW - 0.1, minY: y0 - 0.1, maxX: x0 + size + 0.1, maxY: y0 + totalH + 0.1 },
  };
}

/** The four quadrants (q2=TL, q1=TR, q3=BL, q4=BR), each with its name. */
const quadrantCells = ({ x0, y0, size }: Pick<QuadrantLayout, "x0" | "y0" | "size">, q: DiagramSpec["quadrant"]) => [
  { key: "q2" as const, x: x0, y: y0, label: q?.q2 ?? "" },
  { key: "q1" as const, x: x0 + size / 2, y: y0, label: q?.q1 ?? "" },
  { key: "q3" as const, x: x0, y: y0 + size / 2, label: q?.q3 ?? "" },
  { key: "q4" as const, x: x0 + size / 2, y: y0 + size / 2, label: q?.q4 ?? "" },
];

/** `w`: the room (points) of a line; phraseLines keeps a margin of its own inside `cell`. */
const nameLines = (text: string, w: number, cell: number, pt: number) => phraseLines(text, cell, pt, 2, true) ?? wrapToWidth(text, w, pt);

/** The names of the quadrants at the top of their cells, all at the largest size where each stays on one line. */
function placeNames(lay: Pick<QuadrantLayout, "x0" | "y0" | "size">, q: DiagramSpec["quadrant"]): Pick<QuadrantLayout, "names" | "namePt"> {
  const cells = quadrantCells(lay, q).filter((c) => c.label);
  const half = lay.size / 2;
  const width = (text: string, pt: number, spare: number) => (estTextWidth(text, pt) / 72) * spare;
  let [namePt, room, spare] = [NAME_PT, half - 0.16, NAME_SPARE];
  const fits = () => cells.every((c) => width(c.label, namePt, spare) <= room);
  while (namePt > NAME_MIN_PT && !fits()) namePt -= 0.5;
  if (!fits()) [room, spare] = [half - 0.1, NAME_TIGHT];
  const names = cells.map((c) => {
    const lines = width(c.label, namePt, spare) > room ? nameLines(c.label, (room / spare) * 72, half * 72, namePt) : [c.label];
    const w = Math.min(room, Math.max(...lines.map((l) => width(l, namePt, NAME_SPARE))));
    return { key: c.key, lines, box: { x: c.x + (half - w) / 2, y: c.y + 0.08, w, h: (lines.length * namePt * 1.4) / 72 } };
  });
  return { names, namePt };
}

export function paintQuadrant(dt: DrawTarget, lay: QuadrantLayout, theme: ThemeConfig, q: DiagramSpec["quadrant"]): void {
  const fonts = theme.fonts;
  const { ink: textColor, accent } = figureColorsOf(theme).surface; // all but the axis labels lies ON the cells
  const ink = bareTextColor(theme); // axis labels on the bare slide bg (contrast-derived)
  const { x0, y0, size } = lay;
  const half = size / 2;
  const paint = quadrantPaint(q ?? QuadrantSchema.parse({}), theme);

  for (const c of quadrantCells(lay, q)) {
    const { fill } = paint.areas[c.key];
    dt.beginGroup();
    dt.shape("rect", { x: c.x, y: c.y, w: half, h: half }, { fill, line: { color: accent, width: 0.75 } });
    dt.endGroup();
  }

  for (const n of lay.names) {
    dt.text(n.lines.map((text) => ({ text, fontSize: lay.namePt, fontFace: fonts.heading, color: paint.areas[n.key].ink, bold: true })), n.box, { align: "center", valign: "top", tight: true });
  }

  // centre cross (the two axes), bolder than the cell borders
  dt.line({ x: x0, y: y0 + half }, { x: x0 + size, y: y0 + half }, { color: accent, width: 1.75, arrow: false });
  dt.line({ x: x0 + half, y: y0 }, { x: x0 + half, y: y0 + size }, { color: accent, width: 1.75, arrow: false });

  // axis labels (x: low-left / high-right below; y: high-top / low-bottom on the left)
  const axisT = (text: string, box: { x: number; y: number; w: number; h: number }, align: "left" | "right") =>
    dt.text([{ text, fontSize: 10, fontFace: fonts.body, color: ink, bold: false }], box, { align, valign: "middle", shrink: true });
  if (q?.xLow) axisT(q.xLow, { x: x0, y: y0 + size + 0.06, w: half, h: 0.34 }, "left");
  if (q?.xHigh) axisT(q.xHigh, { x: x0 + half, y: y0 + size + 0.06, w: half, h: 0.34 }, "right");
  if (q?.yHigh) axisT(q.yHigh, { x: x0 - lay.yNameW - 0.06, y: y0 + 0.04, w: lay.yNameW, h: 0.34 }, "right");
  if (q?.yLow) axisT(q.yLow, { x: x0 - lay.yNameW - 0.06, y: y0 + size - 0.38, w: lay.yNameW, h: 0.34 }, "right");

  // plotted points: a dot + its label (each its own sub-group)
  for (const [i, p] of lay.points.entries()) {
    const { fill } = paint.points[i];
    dt.beginGroup();
    dt.shape("circle", { x: p.px - DOT_R, y: p.py - DOT_R, w: 2 * DOT_R, h: 2 * DOT_R }, { fill, line: { color: fill, width: 0 } });
    dt.text(
      [{ text: p.label, fontSize: POINT_PT, fontFace: fonts.body, color: textColor, bold: false }],
      p.at.box,
      { align: LABEL_ALIGN[p.at.side], valign: "middle", tight: true },
    );
    dt.endGroup();
  }
}
