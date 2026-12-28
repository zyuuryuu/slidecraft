/**
 * diagram-scatter.ts — #1062: scatter / bubble chart layout + painter (a "second engine" like diagram-xychart):
 * two number axes, a mark per point, its name beside it, a legend for several series. The ranges come from
 * scatter-data; the bubbles follow PowerPoint's default (area = size, the largest a quarter of the shorter plot
 * side), so the preview looks like the native chart (ADR-0044 D0). Pure logic (R2).
 */
import type { DiagramSpec, Scatter } from "./schema";
import { type ThemeConfig, bareTextColor } from "./theme";
import { chartLayoutSize, estTextWidth, type Box, type DrawTarget } from "./draw-target";
import { SLIDE_W, SLIDE_H } from "./layout-engine";
import { textRoom } from "./figure-text";
import { SERIES_COLORS, tickText } from "./diagram-xychart";
import { dimColor } from "./series-colors";
import { allPoints, isBubble, isPointDim, scatterRanges, xAxisName, type AxisRange } from "./scatter-data";

const LEFT = 0.75;
const RIGHT = 0.3;
const LABEL_PT = 10;
const LABEL_H = 0.2;
const DOT_R = 0.065;
const LEGEND_PITCH = 1.7;
const LEGEND_ROW = 0.3;

export type LabelSide = "r" | "l" | "t" | "b";
interface Mark { x: number; y: number; r: number; color: string; dim?: boolean; si: number; pi: number; label?: { text: string; side: LabelSide; box: Box } }

export interface ScatterLayout {
  x0: number; x1: number; yTop: number; yBot: number;
  /** Where the two axis lines are drawn: at 0 when the range has it, else at the lower end. */
  axisX: number; axisY: number;
  xticks: { at: number; label: string }[];
  yticks: { at: number; label: string }[];
  /** In the order of the data. */
  marks: Mark[];
  legend: { x: number; y: number; label: string; color: string; dim?: boolean }[];
  title?: string;
  xlabel: string;
  ylabel: string;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

const EMPTY: Scatter = { xlabel: "", ylabel: "", series: [] };

const ticks = (r: AxisRange): number[] => {
  const n = Math.floor((r.max - r.min) / r.step + 1e-9);
  return Array.from({ length: n + 1 }, (_, i) => +(r.min + i * r.step).toPrecision(12));
};

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/** The side each name is written on: the first of right, left, above, below that hits nothing, else the one that
 *  hits least. */
function placeLabels(marks: Mark[], names: readonly string[], plot: Box): void {
  const dots = marks.map((m): Box => ({ x: m.x - m.r, y: m.y - m.r, w: 2 * m.r, h: 2 * m.r }));
  const placed: Box[] = [];
  marks.forEach((m, i) => {
    const text = names[i];
    if (!text) return;
    const w = estTextWidth(text, LABEL_PT) / 72 + 0.06;
    const gap = m.r + 0.04;
    const at: Record<LabelSide, Box> = {
      r: { x: m.x + gap, y: m.y - LABEL_H / 2, w, h: LABEL_H },
      l: { x: m.x - gap - w, y: m.y - LABEL_H / 2, w, h: LABEL_H },
      t: { x: m.x - w / 2, y: m.y - gap - LABEL_H, w, h: LABEL_H },
      b: { x: m.x - w / 2, y: m.y + gap, w, h: LABEL_H },
    };
    const cost = (b: Box) => [...dots, ...placed].reduce((sum, o) => sum + overlap(b, o), 0) + 4 * (b.w * b.h - overlap(b, plot));
    const side = (Object.keys(at) as LabelSide[]).reduce((best, s) => (cost(at[s]) < cost(at[best]) - 1e-6 ? s : best), "r");
    placed.push(at[side]);
    m.label = { text, side, box: at[side] };
  });
}

/** @param region the region the chart will be fitted into (inches): laid out in that size, so its text stays near full
 *    size. Omitted → the full-slide layout. */
export function computeScatterLayout(spec: DiagramSpec, contentTop: number, region?: { w: number; h: number }, colors: readonly string[] = SERIES_COLORS): ScatterLayout {
  const fit = region && textRoom(region);
  const s = spec.scatter ?? EMPTY;
  const xlabel = xAxisName(s);
  const items = s.series.length > 1 ? s.series.length : 0;
  const titleH = (spec.title ? 0.4 : 0.08) + (s.ylabel ? 0.24 : 0.04);
  const perRow = (w: number) => Math.max(1, Math.floor((w - LEFT - RIGHT) / LEGEND_PITCH));
  const bottomH = (w: number) => 0.32 + (xlabel ? 0.24 : 0) + (items ? 0.06 + Math.ceil(items / perRow(w)) * LEGEND_ROW : 0);

  const avail = SLIDE_H - contentTop - 0.3;
  const fullH = Math.min(avail, 5.0);
  const full = { minX: 0.1, minY: contentTop + (avail - fullH) / 2, maxX: SLIDE_W - 0.2, maxY: contentTop + (avail + fullH) / 2 };
  const size = fit && chartLayoutSize(fit, { w: LEFT + RIGHT + 2.2, h: titleH + 1.4 + bottomH(fit.w) }, full);
  const bbox = size ? { minX: 0.1, minY: contentTop, maxX: 0.1 + size.w, maxY: contentTop + size.h } : full;
  const width = bbox.maxX - bbox.minX;
  const [x0, x1, yTop, yBot] = [bbox.minX + LEFT, bbox.maxX - RIGHT, bbox.minY + titleH, bbox.maxY - bottomH(width)];

  const { x, y } = scatterRanges(s);
  const share = (v: number, r: AxisRange) => (Math.max(r.min, Math.min(r.max, v)) - r.min) / (r.max - r.min);
  const xToPix = (v: number) => x0 + share(v, x) * (x1 - x0);
  const yToPix = (v: number) => yBot - share(v, y) * (yBot - yTop);

  const largest = Math.max(0, ...allPoints(s).map((p) => p.size ?? 0));
  const maxR = Math.min(x1 - x0, yBot - yTop) / 8;
  const radius = (size: number | undefined) => (isBubble(s) ? Math.max(0.03, maxR * Math.sqrt(Math.max(0, size ?? 0) / (largest || 1))) : DOT_R);
  const marks = s.series.flatMap((r, si) => r.points.map((p, pi): Mark => ({
    x: xToPix(p.x), y: yToPix(p.y), r: radius(p.size), color: colors[si % colors.length], si, pi,
    ...(isPointDim(s, si, p.label) ? { dim: true } : {}),
  })));
  placeLabels(marks, allPoints(s).map((p) => p.label), { x: x0, y: yTop, w: x1 - x0 + RIGHT, h: yBot - yTop });

  const legendY = yBot + 0.32 + (xlabel ? 0.24 : 0) + 0.04;
  const legend = items ? s.series.map((r, si) => ({
    x: x0 + (si % perRow(width)) * LEGEND_PITCH, y: legendY + Math.floor(si / perRow(width)) * LEGEND_ROW,
    label: r.name || `系列 ${si + 1}`, color: colors[si % colors.length], ...(isPointDim(s, si) ? { dim: true } : {}),
  })) : [];

  return {
    x0, x1, yTop, yBot, axisX: xToPix(0), axisY: yToPix(0), marks, legend, title: spec.title, xlabel, ylabel: s.ylabel, bbox,
    xticks: ticks(x).map((v) => ({ at: xToPix(v), label: tickText(v) })),
    yticks: ticks(y).map((v) => ({ at: yToPix(v), label: tickText(v) })),
  };
}

export function paintScatter(dt: DrawTarget, lay: ScatterLayout, theme: ThemeConfig): void {
  const ink = bareTextColor(theme);
  const page = theme.diagram_style.slide_bg ?? "#FFFFFF";
  const run = (text: string, fontSize: number, bold = false) => [{ text, fontSize, fontFace: theme.fonts.body, color: ink, bold }];
  const paint = (p: { color: string; dim?: boolean }) => (p.dim ? dimColor(p.color, theme) : p.color);
  const grid = { color: theme.diagram_style.edge_color, width: 0.5, dash: true, arrow: false };
  const axis = { color: ink, width: 1, arrow: false };

  if (lay.title) {
    dt.text([{ text: lay.title, fontSize: 13, fontFace: theme.fonts.heading, color: ink, bold: true }],
      { x: lay.x0 - 0.4, y: lay.bbox.minY, w: lay.x1 - lay.x0 + 0.4, h: 0.36 }, { align: "center", valign: "middle", shrink: true });
  }
  for (const t of lay.yticks) {
    dt.line({ x: lay.x0, y: t.at }, { x: lay.x1, y: t.at }, grid);
    dt.text(run(t.label, 9), { x: lay.x0 - 0.72, y: t.at - 0.12, w: 0.65, h: 0.24 }, { align: "right", valign: "middle", shrink: true });
  }
  for (const t of lay.xticks) {
    dt.line({ x: t.at, y: lay.yTop }, { x: t.at, y: lay.yBot }, grid);
    dt.text(run(t.label, 9), { x: t.at - 0.4, y: lay.yBot + 0.04, w: 0.8, h: 0.24 }, { align: "center", valign: "middle", shrink: true });
  }
  dt.line({ x: lay.x0, y: lay.axisY }, { x: lay.x1, y: lay.axisY }, axis);
  dt.line({ x: lay.axisX, y: lay.yTop }, { x: lay.axisX, y: lay.yBot }, axis);
  if (lay.ylabel) dt.text(run(lay.ylabel, 9), { x: lay.x0 - 0.7, y: lay.yTop - 0.28, w: 3, h: 0.22 }, { align: "left", valign: "middle", shrink: true });
  if (lay.xlabel) dt.text(run(lay.xlabel, 9), { x: lay.x0, y: lay.yBot + 0.28, w: lay.x1 - lay.x0, h: 0.24 }, { align: "center", valign: "middle", shrink: true });

  for (const m of [...lay.marks].sort((a, b) => b.r - a.r)) { // a small bubble stays visible on a large one
    dt.shape("circle", { x: m.x - m.r, y: m.y - m.r, w: 2 * m.r, h: 2 * m.r }, { fill: paint(m), line: { color: page, width: 0.75 } });
  }
  const align = { r: "left", l: "right", t: "center", b: "center" } as const;
  for (const { label } of lay.marks) {
    if (label) dt.text(run(label.text, LABEL_PT), label.box, { align: align[label.side], valign: "middle", tight: true });
  }
  for (const l of lay.legend) {
    dt.beginGroup();
    dt.shape("circle", { x: l.x + 0.03, y: l.y + 0.06, w: 0.14, h: 0.14 }, { fill: paint(l), line: { color: paint(l), width: 0 } });
    dt.text(run(l.label, 9), { x: l.x + 0.26, y: l.y, w: 1.4, h: 0.26 }, { align: "left", valign: "middle", shrink: true });
    dt.endGroup();
  }
}
