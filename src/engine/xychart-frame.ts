/**
 * xychart-frame.ts — the room a bar / line chart needs around its plot (names, numbers, legend, marks, table), and its
 * frame when it is laid out for a region (#918). diagram-xychart places everything inside. Inches. Pure logic (R2).
 */
import type { DiagramSpec, XyChart } from "./schema";
import { FIT_PAD, chartLayoutSize, estTextWidth } from "./draw-target";
import { chartTextScale, textRoom } from "./figure-text";
import { LEGEND_PITCH, NAME_LINE_H, nameSlot, placeLegend } from "./chart-names";
import { axisText, barStyle, hasExtras, hidesAxis, isHorizontal, isRight, xychartRange } from "./xychart-data";
import { legendSeries } from "./xychart-extras";
import { groupsLeft } from "./xychart-groups";
import { marksHeadroom, marksRight } from "./xychart-marks";
import { tableBeside, tableUnder, underHeight } from "./xychart-table";

interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

/** Bounds around the plot (inches): tick labels on the left, a margin on the right. */
const LEFT = 0.85;
/** The same in a narrow region, where the plot needs the width more than the tick labels do. */
const NARROW_LEFT = 0.6;
const NARROW_W = 3.2;
const RIGHT = 0.25;
const NO_TICKS = 0.2;
/** A chart whose bars stand at columns of text (FigureBox.pinned): what the axis takes besides its numbers, and the
 *  margin at the right. */
const PINNED_TICKS = 0.24;
const PINNED_RIGHT = 0.05;
export const LEGEND_ROW = 0.3;
/** What a legend over the whole frame keeps from its edges. */
const LEGEND_EDGE = 0.1;
/** Smallest plot height a region chart is laid out with: up to 6 tick labels stay apart. */
const MIN_PLOT_H = 0.9;
/** The same for a plain chart, which can do with 3 or 4 tick labels: shrinking the figure would shrink its text. */
const LOW_PLOT_H = 0.7;
const AXIS_NAME_H = 0.22;
/** Value labels: text size, the row one takes, and the smallest size it shrinks to in a small bar. */
export const VALUE_PT = 10;
export const VALUE_H = 0.2;
export const VALUE_MIN_PT = 7;
/** Sideways bars: the widest column of category names, and the height a category needs. */
const NAME_MAX_W = 2.4;
const NAME_ROW = 0.24;

export const nameWidth = (cats: readonly string[]) => Math.min(NAME_MAX_W, Math.max(0.5, ...cats.map((c) => estTextWidth(c, 9) / 72 + 0.2)));
export const legendName = (x: XyChart, i: number) => x.series[i].name || `${x.series[i].kind} ${i + 1}`;
export const legendItems = (x: XyChart | undefined): number => (x ? legendSeries(x).length : 0);
/** Rows above the plot: the title, the value axis' name (a region chart's own row), the topmost value label. */
export const headroom = (x: XyChart | undefined) => (x?.labels && !isHorizontal(x) ? VALUE_H : 0);

/** Rows for the names of the axes: above the plot (left and right), and under what is written below it. Sideways bars
 *  have the value axis below, and the categories' name above their column. */
export function axisNameRows(x: XyChart | undefined): { above: number; below: number } {
  const [above, below] = x && isHorizontal(x) ? [x.xlabel, x.ylabel] : [x?.ylabel || x?.ylabel2, x?.xlabel];
  return { above: above ? AXIS_NAME_H : 0, below: below ? AXIS_NAME_H : 0 };
}

/** From the frame's left edge to the plot: the axis' numbers or the names of the bars, and what stands before them. */
export function leftOf(x: XyChart | undefined, ticks = LEFT): number {
  if (x && isHorizontal(x)) return groupsLeft(x) + nameWidth(x.categories);
  return Math.max(hidesAxis(x) ? NO_TICKS : ticks, tableUnder(x).nameW);
}
/** The width of the axis' longest number: one that reaches 100,000 needs more than a narrow chart leaves. */
function ticksWidth(x: XyChart | undefined): number {
  const r = xychartRange(x);
  return Math.max(...[r.ymin, r.ymax].map((v) => estTextWidth(axisText(v, r), 9) / 72));
}
/** Right of the plot, in a chart `chartW` wide. */
export function rightOf(x: XyChart | undefined, chartW: number, least = RIGHT): number {
  const extra = marksRight(x, !!x && isHorizontal(x), chartW);
  return Math.max(least, extra.ticks + extra.names);
}

/** The row under the plot: the category names, or the numbers of sideways bars, which may be left out. */
export const ticksBelow = (x: XyChart | undefined): number => (x && isHorizontal(x) && hidesAxis(x) ? 0.14 : 0.32);

/** #918: the frame of a chart laid out in a region of size `fit`: as wide as the region, wider only when the category
 *  names would run into each other. The axis name gets a row of its own under the title (a narrow chart's centred
 *  title would reach it), and the legend wraps into rows. `pinnedTicks`: the width of the axis'
 *  numbers of a pinned chart, whose axis takes no more than them. */
function regionFrame(spec: DiagramSpec, contentTop: number, fit: { w: number; h: number }, full: Bounds, pinnedTicks?: number) {
  const x = spec.xychart;
  const cats = x?.categories ?? [];
  const sideways = !!x && isHorizontal(x);
  const entries = x ? legendSeries(x).map((i) => legendName(x, i)) : [];
  const left = leftOf(x, pinnedTicks !== undefined ? pinnedTicks + PINNED_TICKS : Math.max(fit.w < NARROW_W ? NARROW_LEFT : LEFT, ticksWidth(x) + 0.12));
  const right = rightOf(x, fit.w, sideways ? RIGHT + 0.15 : pinnedTicks !== undefined ? PINNED_RIGHT : RIGHT);
  const names = axisNameRows(x);
  const legend = (w: number) => placeLegend(entries, { x: left, w: w - left - right }, { x: LEGEND_EDGE, w: w - 2 * LEGEND_EDGE });
  const under = (w: number) => underHeight(x, (w - left - right) / Math.max(1, cats.length));
  const bottom = (w: number, rows: 1 | 2) => under(w) + (entries.length ? ticksBelow(x) + legend(w).rows * LEGEND_ROW : ticksBelow(x) + 0.03) + names.below + (rows - 1) * NAME_LINE_H;
  // the axis name stands beside the topmost value, over the axis; two axes have their numbers there
  const above = x?.series.some((_, i) => isRight(x, i)) ? names.above + headroom(x) : Math.max(names.above, headroom(x));
  const titleH = (spec.title ? 0.4 : 0.08) + above + marksHeadroom(x, sideways, fit.w);
  const plotH = sideways ? Math.max(MIN_PLOT_H, Math.max(NAME_ROW, tableBeside(x, fit.w).row) * cats.length) : x && !hasExtras(x) && ["clustered", "waterfall"].includes(barStyle(x)) ? LOW_PLOT_H : MIN_PLOT_H;
  const sized = (rows: 1 | 2) => {
    const minW = left + right + Math.max(entries.length ? LEGEND_PITCH : 0, sideways ? 1.3 : Math.max(tableUnder(x).slot, nameSlot(cats, rows)) * Math.max(1, cats.length));
    return { rows, ...chartLayoutSize(fit, { w: minW, h: 0.05 + titleH + plotH + bottom(Math.max(minW, fit.w), rows) }, full) };
  };
  // the names go on two lines where that lets the chart be drawn larger (a smaller layout is drawn larger)
  const [one, two] = [sized(1), sized(2)];
  const { rows, w, h } = !sideways && two.w < one.w - 1e-6 ? two : one;
  const minX = 0.1;
  return {
    x0: minX + left, x1: minX + w - right, yTop: contentTop + titleH, yBot: contentTop - 0.05 + h - bottom(w, rows),
    titleY: contentTop - 0.02, legend: legend(w).places, rows,
    bbox: { minX, minY: contentTop - 0.05, maxX: minX + w, maxY: contentTop - 0.05 + h },
  };
}

/** The frame whose text comes out largest in a region of size `fit`, up to chartTextScale. A table beside the bars gets a
 *  share of the width: laid out for a smaller chart, its sentences take more lines and may need more height than the
 *  larger text is worth. */
export function largestFrame(spec: DiagramSpec, contentTop: number, fit: { w: number; h: number; textPt?: number }, full: Bounds, pinnedTicks?: number) {
  const most = chartTextScale(fit.textPt);
  const drawn = ({ bbox }: { bbox: Bounds }) => Math.min((fit.w - 2 * FIT_PAD) / (bbox.maxX - bbox.minX), (fit.h - 2 * FIT_PAD) / (bbox.maxY - bbox.minY));
  const at = (scale: number) => { const room = textRoom(fit, scale); return { chartW: room.w, frame: regionFrame(spec, contentTop, room, full, pinnedTicks) }; };
  let best = at(most);
  if (!spec.xychart?.table?.length) return best;
  for (let scale = most - 0.05; scale > 0.8 && drawn(best.frame) < scale; scale -= 0.05) {
    const next = at(scale);
    if (drawn(next.frame) > drawn(best.frame) + 0.01) best = next;
  }
  return best;
}
