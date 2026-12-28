/**
 * diagram-xychart.ts — Bar / line / area chart layout + painter (a "second
 * engine"). Mirrors Mermaid `xychart-beta`: a categorical x-axis with one or
 * more numeric series, each rendered as grouped bars or a polyline. Drawn with
 * native shapes (axes, gridlines, bars, line + dots, legend) — not an image.
 * #1062 adds stacked / 100 % / waterfall / sideways bars, areas, value labels and a highlight; the amounts they
 * draw come from xychart-data, this file only places them. The Mermaid text form is in xychart-mermaid.
 *
 * Pure logic (R2): no DOM / Tauri.
 */

import type { DiagramSpec, XyChart } from "./schema";
import { type ThemeConfig, bareTextColor } from "./theme";
import { chartLayoutSize, estTextWidth, type DrawTarget } from "./draw-target";
import { SLIDE_W, SLIDE_H } from "./layout-engine";
import { textRoom } from "./figure-text";
import { LEGEND_KEY_W, LEGEND_NAME_MAX, LEGEND_PITCH, NAME_LINE_H, NAME_LINE_MAX, NAME_PT, legendColumns, nameLines, nameSlot } from "./chart-names";
import { pieLabelInk } from "./diagram-pie";
import { BUILTIN_STEPS, dimColor, highlightFirst, type StepColors } from "./series-colors";
import {
  areaBands, barSpans, barStyle, drawnSeries, edgeToEdge, hasExtras, isDim, isHorizontal, isRight, isZeroBar, labelDecimals, labelText, niceCeil,
  rangeOnPlot, rightRange, stackTotals, withinCategories, type ValueRange,
} from "./xychart-data";
import { legendSeries } from "./xychart-extras";
import { BAR_FILL, TARGET_THICK, barsShare, marksHeadroom, marksRight, placeMarks, type XyMarks } from "./xychart-marks";
import { LINE_EDGE_PT, LINE_PT, beside, clearValues, overBars, plateOf, type PlacedValue } from "./xychart-labels";
import { paintAxes } from "./xychart-axes-paint";
import { endColor, pageColor, paintEnds, paintOverlay, paintTargets } from "./xychart-marks-paint";

export { xychartRange } from "./xychart-data";

// Distinct series colours (bars + lines share the palette by series index).
export const SERIES_COLORS = ["#3B82F6", "#06B6D4", "#F59E0B", "#10B981", "#EF4444", "#8B5CF6"];

// ── layout + paint ──
function fmtNum(v: number): string {
  if (Math.abs(v) >= 1000) return `${+(v / 1000).toFixed(1)}k`;
  return `${+v.toFixed(Math.abs(v) < 10 && v % 1 !== 0 ? 1 : 0)}`;
}

/** A tick on a whole step (#1057), with all its decimals: fmtNum would write both 0.05 and 0.1 as "0.1". */
export const tickText = (v: number) => (Math.abs(v) >= 1000 ? `${+(v / 1000).toFixed(6)}k` : `${+v.toFixed(6)}`);

type Pt = { x: number; y: number };
/** A colour, faded by the painter when `dim` (only the painter knows the page). */
interface Paint { color: string; dim?: boolean }

export interface XychartLayout {
  x0: number; x1: number; yTop: number; yBot: number;
  /** Where the bars stand and the category axis is drawn: the 0 line, or the plot edge nearest to it (#1057). */
  yBase: number;
  /** What a second line of the category names takes below the plot; 0 when every name has one line. */
  nameDrop: number;
  /** #1062: sideways bars — the ticks then run along x, the category names down the left, and the 0 line is at xBase. */
  horizontal?: { xBase: number; labelW: number };
  yticks: { y: number; x?: number; label: string }[];
  /** The value axis: xychartRange, with fewer ticks on a low plot. */
  range: ValueRange;
  /** Written values say what gridlines help to read, and would lie on them. */
  grid: boolean;
  bars: ({ x: number; y: number; w: number; h: number } & Paint)[];
  areas: ({ upper: Pt[]; lower: Pt[] } & Paint)[];
  /** `over`: it runs over bars, so it gets an edge in the page's colour. */
  polylines: ({ si: number; pts: Pt[]; over?: boolean } & Paint)[];
  /** Category names: `x` = the slot's centre, or for sideways bars `y` = its centre. */
  xlabels: { x: number; y?: number; label: string; /** in a chart with names of two lines (#1097) */ lines?: string[] }[];
  /** #1062: the written values; `on` = the fill the text lies on (absent: the page). */
  values: PlacedValue[];
  /** `w` = the width of the name */
  legend: ({ x: number; y: number; w: number; label: string; kind: "bar" | "line" | "area" | "target" } & Paint)[];
  /** #1126: the right axis, and what is drawn beside the bars and lines. */
  /** `apart`: the two axes have a part of the height each, so gridlines would serve neither. */
  right?: { ticks: { y: number; label: string }[]; name: string; apart: boolean };
  marks?: XyMarks;
  /** Where the rows above the plot begin (the axis names stand on it). */
  headY: number;
  title?: string;
  titleY: number;
  ylabel: string; xlabel: string;
  bbox: { minX: number; minY: number; maxX: number; maxY: number };
}

/** Bounds around the plot (inches): tick labels on the left, a margin on the right. */
const LEFT = 0.85;
/** The same in a narrow region, where the plot needs the width more than the tick labels do. */
const NARROW_LEFT = 0.6;
const NARROW_W = 3.2;
const RIGHT = 0.25;
const LEGEND_ROW = 0.3;
/** Smallest plot height a region chart is laid out with: up to 6 tick labels stay apart. */
const MIN_PLOT_H = 1.0;
/** The same for a plain chart, which can do with 3 or 4 tick labels: shrinking the figure would shrink its text. */
const LOW_PLOT_H = 0.7;
const AXIS_NAME_H = 0.22;
/** Value labels: text size, the row one takes, and the smallest size it shrinks to in a small bar. */
const VALUE_PT = 10;
const VALUE_H = 0.2;
const VALUE_MIN_PT = 7;
/** Sideways bars: the widest column of category names, and the height a category needs. */
const NAME_MAX_W = 2.4;
const NAME_ROW = 0.3;

const nameWidth = (cats: readonly string[]) => Math.min(NAME_MAX_W, Math.max(0.5, ...cats.map((c) => estTextWidth(c, 9) / 72 + 0.2)));
const legendName = (x: XyChart, i: number) => x.series[i].name || `${x.series[i].kind} ${i + 1}`;
const legendItems = (x: XyChart | undefined): number => (x ? legendSeries(x).length : 0);
/** Rows above the plot: the title, the value axis' name (a region chart's own row), the topmost value label. */
const headroom = (x: XyChart | undefined) => (x?.labels && !isHorizontal(x) ? VALUE_H : 0);

/** Rows for the names of the axes: above the plot (left and right), and under what is written below it. Sideways bars
 *  have the value axis below, and the categories' name above their column. */
function axisNameRows(x: XyChart | undefined): { above: number; below: number } {
  const [above, below] = x && isHorizontal(x) ? [x.xlabel, x.ylabel] : [x?.ylabel || x?.ylabel2, x?.xlabel];
  return { above: above ? AXIS_NAME_H : 0, below: below ? AXIS_NAME_H : 0 };
}

/** #918: the frame of a chart laid out in a region of size `fit`: as wide as the region, wider only when the category
 *  names would run into each other. The axis name gets a row of its own under the title (a narrow chart's centred
 *  title would reach it), and the legend wraps into rows. */
function regionFrame(spec: DiagramSpec, contentTop: number, fit: { w: number; h: number }) {
  const x = spec.xychart;
  const cats = x?.categories ?? [];
  const sideways = !!x && isHorizontal(x);
  const entries = x ? legendSeries(x).map((i) => legendName(x, i)) : [];
  const left = sideways ? nameWidth(cats) : fit.w < NARROW_W ? NARROW_LEFT : LEFT;
  const extra = marksRight(x, sideways);
  const right = Math.max(sideways ? RIGHT + 0.15 : RIGHT, extra.ticks + extra.names);
  const names = axisNameRows(x);
  const columns = (w: number) => legendColumns(entries, w - left - right);
  const bottom = (w: number, rows: 1 | 2) => (entries.length ? 0.32 + Math.ceil(entries.length / columns(w).perRow) * LEGEND_ROW : 0.35) + names.below + (rows - 1) * NAME_LINE_H;
  const titleH = (spec.title ? 0.4 : 0.08) + names.above + headroom(x) + marksHeadroom(x, sideways);
  const plotH = sideways ? Math.max(MIN_PLOT_H, NAME_ROW * cats.length) : x && !hasExtras(x) && ["clustered", "waterfall"].includes(barStyle(x)) ? LOW_PLOT_H : MIN_PLOT_H;
  const full = computeXychartLayout(spec, contentTop).bbox;
  const sized = (rows: 1 | 2) => {
    const minW = left + right + Math.max(LEGEND_PITCH, sideways ? 2 : nameSlot(cats, rows) * Math.max(1, cats.length));
    return { rows, ...chartLayoutSize(fit, { w: minW, h: 0.05 + titleH + plotH + bottom(Math.max(minW, fit.w), rows) }, full) };
  };
  // the names go on two lines where that lets the chart be drawn larger (a smaller layout is drawn larger)
  const [one, two] = [sized(1), sized(2)];
  const { rows, w, h } = !sideways && two.w < one.w - 1e-6 ? two : one;
  const minX = 0.1;
  return {
    x0: minX + left, x1: minX + w - right, yTop: contentTop + titleH, yBot: contentTop - 0.05 + h - bottom(w, rows),
    titleY: contentTop - 0.02, legend: columns(w), rows,
    bbox: { minX, minY: contentTop - 0.05, maxX: minX + w, maxY: contentTop - 0.05 + h },
  };
}

/** @param fit the region the chart will be fitted into (inches). Given → laid out for that size, so the text is
 *    readable there (#918, figure-text). Omitted → the full-slide layout, unchanged. */
export function computeXychartLayout(spec: DiagramSpec, contentTop: number, fit?: { w: number; h: number }, palette: readonly string[] = SERIES_COLORS, steps: StepColors = BUILTIN_STEPS): XychartLayout {
  const x = spec.xychart && withinCategories(spec.xychart);
  const cats = x?.categories ?? [];
  const series = x ? drawnSeries(x) : [];
  const n = Math.max(1, cats.length || Math.max(0, ...series.map((s) => s.values.length))); // #1090: unnamed items keep their place
  const sideways = !!x && isHorizontal(x);
  const style = x ? barStyle(x) : "clustered";

  const colors = x ? highlightFirst(palette, x.series.map((_, si) => !isDim(x, si))) : palette;

  // vertical block, centred so the chart clears the slide title/subtitle
  const over = marksHeadroom(x, sideways);
  const titleH = (spec.title ? 0.4 : 0.08) + headroom(x) + over + (sideways ? axisNameRows(x).above : 0);
  const legendH = legendItems(x) ? 0.42 : 0.0;
  const avail = SLIDE_H - contentTop - 0.3;
  const blockH = Math.min(avail, 5.0);
  const top = contentTop + Math.max(0, (avail - blockH) / 2);
  const nameBelow = axisNameRows(x).below;

  const frame = fit && regionFrame(spec, contentTop, textRoom(fit));
  const x0 = frame?.x0 ?? (sideways ? 0.1 + nameWidth(cats) : 0.95);
  const extra = marksRight(x, sideways);
  const x1 = frame?.x1 ?? SLIDE_W - 0.2 - Math.max(RIGHT, extra.ticks + extra.names);
  const yTop = frame?.yTop ?? top + titleH;
  const yBot = frame?.yBot ?? top + blockH - 0.42 - legendH - nameBelow; // leave room for x labels + legend
  const range = rangeOnPlot(x, yBot - yTop);
  const { ymin, ymax } = range;
  const clamp = (v: number) => Math.max(ymin, Math.min(ymax, v));
  const share = (v: number) => (v - ymin) / (ymax - ymin);
  const other = x && rightRange(x);
  const yToPix = (v: number, si = -1) => {
    if (!other || !x || !isRight(x, si)) return yBot - share(clamp(v)) * (yBot - yTop);
    return yBot - ((Math.max(other.ymin, Math.min(other.ymax, v)) - other.ymin) / (other.ymax - other.ymin)) * (yBot - yTop);
  };
  const xToPix = (v: number) => x0 + share(v) * (x1 - x0);
  const base = Math.min(0, ymax);
  const yBase = ymin >= 0 ? yBot : yToPix(base);

  // value ticks
  const step = range.step ?? niceCeil((ymax - ymin) / 5);
  const yticks: XychartLayout["yticks"] = [];
  const unit = style === "percent" ? "%" : "";
  for (let v = ymin; v <= (range.shownTo ?? ymax) + 1e-9; v += step) {
    yticks.push({ y: sideways ? yBot : yToPix(v), ...(sideways ? { x: xToPix(v) } : {}), label: (range.step ? tickText(v) : fmtNum(v)) + unit });
  }

  const edges = !!x && edgeToEdge(x);
  const slotW = (sideways ? yBot - yTop : x1 - x0) / (edges ? n - 1 : n);
  const slotAt = (i: number) => (sideways ? yTop : x0) + (i + (edges ? 0 : 0.5)) * slotW;
  const nameDrop = ((frame?.rows ?? 1) - 1) * NAME_LINE_H;
  const inLines = (c: string) => (nameDrop ? { lines: nameLines(c, slotW) } : {});
  const xlabels = cats.map((c, i) => (sideways ? { x: x0, y: slotAt(i), label: c } : { x: slotAt(i), label: c, ...inLines(c) }));

  let values: XychartLayout["values"] = [];
  const decimals = x ? labelDecimals(x) : 0;
  const write = (v: number, signed = false) => labelText(v, decimals, signed);
  const decimals2 = x && other ? labelDecimals(x, true) : 0;
  /** A value beside the end of a bar (`after` = past its upper / right end), centred on `mid` along the categories. */
  const atEnd = (text: string, mid: number, room: number, end: number, after: boolean, bold = false) => {
    if (sideways) {
      const w = estTextWidth(text, VALUE_PT) / 72 + 0.15;
      values.push({ x: after ? end + 0.04 : end - 0.04 - w, y: mid - VALUE_H / 2, w, h: VALUE_H, text, pt: VALUE_PT, align: after ? "left" : "right", bold });
      return;
    }
    const w = estTextWidth(text, VALUE_PT) / 72;
    const pt = Math.max(VALUE_MIN_PT, Math.min(VALUE_PT, (VALUE_PT * room) / w));
    const boxW = Math.max(room, w) + 0.2;
    values.push({ x: mid - boxW / 2, y: after ? end - VALUE_H - 0.01 : end + 0.01, w: boxW, h: VALUE_H, text, pt, align: "center", bold });
  };

  // bars: side by side within each category slot, or one pile / step per slot
  const bars: XychartLayout["bars"] = [];
  const rangeInside = !!x && style === "range" && sideways && barSpans(x).every((b) => xToPix(clamp(b.to)) - xToPix(clamp(b.from)) > estTextWidth(`${write(b.from)}〜${write(b.to)}`, VALUE_PT) / 72 + 0.1);
  for (const b of x ? barSpans(x) : []) {
    if (style !== "clustered" && b.from === b.to) continue;
    const groupW = slotW * barsShare(x!);
    const barW = groupW / b.slots;
    const start = slotAt(b.ci) - groupW / 2 + (b.slot + (1 - BAR_FILL) / 2) * barW;
    const w = barW * BAR_FILL;
    const paint: Paint = { color: b.role ? steps[b.role] : colors[b.si % colors.length], ...(b.dim ? { dim: true } : {}) };
    let rect: { x: number; y: number; w: number; h: number };
    if (sideways) {
      const [a, z] = [xToPix(clamp(b.from)), xToPix(clamp(b.to))];
      rect = { x: Math.min(a, z), y: start, w: Math.max(0.02, Math.abs(z - a)), h: w };
    } else {
      // #1057: a value below 0 hangs from the 0 line; a side-by-side bar on an axis above 0 stands on the plot's edge
      const from = style === "clustered" ? yBase : yToPix(clamp(b.from));
      const to = yToPix(clamp(b.to));
      const down = to > from;
      const h = Math.max(0.02, Math.abs(to - from)); // a small value still shows, on its own side of the 0 line
      rect = { x: start, y: down ? from : from - h, w, h };
    }
    if (b.from !== b.to) bars.push({ ...rect, ...paint });
    if (!x?.labels) {
      // no bar says "missing" as well as "none", so a 0 is written even where the other values are not
      if (isZeroBar(x, b.value)) atEnd("0", start + w / 2, barW, sideways ? rect.x : yBase, true);
      continue;
    }
    if (style === "clustered" || style === "waterfall") {
      const below = Math.max(b.from, b.to) <= 0 && Math.min(b.from, b.to) < 0;
      const end = sideways ? (below ? rect.x : rect.x + rect.w) : below ? rect.y + rect.h : rect.y;
      atEnd(write(b.value, b.role === "up" || b.role === "down"), start + w / 2, barW, end, !below);
      const v = values[values.length - 1];
      if (style === "waterfall" || below) continue;
      v.of = { si: b.si, ci: b.ci };
      if (sideways ? rect.w > v.w : rect.h > VALUE_H + 0.05) v.alts = [{ place: "inEnd", ...(sideways ? { x: end - 0.04 - v.w, align: "right" } : { y: end + 0.03 }) }, { place: "ctr", ...(sideways ? { x: rect.x + (rect.w - v.w) / 2, align: "center" } : { y: rect.y + (rect.h - v.h) / 2 }) }];
    } else if (style === "range") {
      const text = `${write(b.from)}〜${write(b.to)}`;
      if (rangeInside) values.push({ x: rect.x, y: rect.y + rect.h / 2 - VALUE_H / 2, w: rect.w, h: VALUE_H, text, pt: VALUE_PT, align: "center", on: paint });
      else atEnd(text, start + w / 2, slotW, sideways ? rect.x + rect.w : rect.y, true);
    } else {
      const pt = sideways
        ? Math.max(VALUE_MIN_PT, Math.min(VALUE_PT, (VALUE_PT * rect.w) / (estTextWidth(write(b.value), VALUE_PT) / 72 + 0.04)))
        : Math.max(VALUE_MIN_PT, Math.min(VALUE_PT, rect.h * 72 * 0.8));
      const boxW = Math.max(rect.w, 0.7);
      values.push({ x: rect.x + rect.w / 2 - boxW / 2, y: rect.y + rect.h / 2 - VALUE_H / 2, w: boxW, h: VALUE_H, text: write(b.value), pt, align: "center", on: paint });
    }
  }
  for (const t of x ? stackTotals(x) : []) {
    atEnd(write(t.value), slotAt(t.ci), slotW, sideways ? xToPix(clamp(t.at)) : yToPix(clamp(t.at)), true, true);
  }

  const dimSeries = (si: number) => (x && isDim(x, si) ? { dim: true } : {});
  const centred = (px: number, py: number, text: string, on?: Paint, align: "left" | "center" | "right" = "center") =>
    values.push({ x: px + { left: 0.04, center: -0.45, right: -0.94 }[align], y: py, w: 0.9, h: VALUE_H, text, pt: VALUE_PT, align, ...(on ? { on } : {}) });

  const areas: XychartLayout["areas"] = (x && style !== "waterfall" ? areaBands(x) : []).map((a) => {
    const paint: Paint = { color: colors[a.si % colors.length], ...dimSeries(a.si) };
    const line = (vs: number[]) => vs.map((v, i) => ({ x: slotAt(i), y: yToPix(clamp(v)) }));
    const [upper, lower] = [line(a.upper), line(a.lower)];
    if (x?.labels) upper.forEach((p, i) => centred(p.x, (p.y + lower[i].y) / 2 - VALUE_H / 2, write(x.series[a.si].values[i]), paint,
      upper.length < 2 ? "center" : i === 0 ? "left" : i === upper.length - 1 ? "right" : "center")); // the end labels stay on the area
    return { upper, lower, ...paint };
  });

  // line series → polylines through category centres
  const polylines: XychartLayout["polylines"] = series.map((s, gi) => ({ s, gi }))
    .filter((o) => o.s.kind === "line")
    .map((o) => {
      const pts = o.s.values.map((val, i) => ({ x: slotAt(i), y: yToPix(val, o.gi) }));
      if (x?.labels) pts.forEach((p, i) => {
        centred(p.x, p.y - VALUE_H - 0.06, other && isRight(x, o.gi) ? labelText(o.s.values[i], decimals2) : write(o.s.values[i]));
        Object.assign(values[values.length - 1], { of: { si: o.gi, ci: i }, alts: beside(p), ...(bars.length ? { says: { color: colors[o.gi % colors.length], ...dimSeries(o.gi) } } : {}) });
      });
      return { si: o.gi, color: colors[o.gi % colors.length], ...dimSeries(o.gi), pts, ...(overBars(pts, bars) ? { over: true } : {}) };
    });

  const legendY = yBot + 0.32 + nameBelow + nameDrop;
  const { pitch, perRow } = frame?.legend ?? { pitch: LEGEND_PITCH, perRow: Infinity };
  const legend = (x ? legendSeries(x) : []).map((gi, i): XychartLayout["legend"][number] => {
    return { x: x0 + (i % perRow) * pitch, w: Math.min(LEGEND_NAME_MAX, pitch - LEGEND_KEY_W), y: legendY + Math.floor(i / perRow) * LEGEND_ROW, color: colors[gi % colors.length], ...dimSeries(gi), label: legendName(x!, gi), kind: series[gi].kind };
  });

  let marks: XyMarks | undefined;
  if (x && hasExtras(x)) {
    const at = (v: number, si?: number) => (sideways ? xToPix(clamp(v)) : yToPix(v, si));
    ({ marks, values } = placeMarks(x, { x0, x1, yTop, yBot, sideways, slotAt, slotW, at, ceiling: yTop - headroom(x) - over + 0.02, colors, bars, polylines, values }));
  } else if (x?.labels && polylines.length) {
    values = clearValues(values, { blocks: [], bars, lines: polylines });
  }
  const right: XychartLayout["right"] = other && { name: x.ylabel2 ?? "", ticks: [], apart: range.shownTo !== undefined };
  for (let v = other?.shownFrom ?? other?.ymin ?? 0; other && v <= other.ymax + 1e-9; v += other.step) right?.ticks.push({ y: yBot - ((v - other.ymin) / (other.ymax - other.ymin)) * (yBot - yTop), label: tickText(v) });

  return {
    ...(right ? { right } : {}), ...(marks ? { marks } : {}), headY: yTop - over - (right && frame ? headroom(x) : 0),
    x0, x1, yTop, yBot, yBase, nameDrop, yticks, range, grid: !x?.labels && !right?.apart, bars, areas, polylines, xlabels, values, legend, title: spec.title, titleY: frame?.titleY ?? yTop - headroom(x) - over - 0.42, ylabel: x?.ylabel ?? "", xlabel: x?.xlabel ?? "",
    ...(sideways ? { horizontal: { xBase: xToPix(Math.max(ymin, base)), labelW: nameWidth(cats) } } : {}),
    bbox: frame?.bbox ?? { minX: 0.1, minY: top - 0.05, maxX: SLIDE_W - 0.2, maxY: (legend.length ? legendY + 0.3 : yBot + 0.35 + nameBelow) },
  };
}

export function paintXychart(dt: DrawTarget, lay: XychartLayout, theme: ThemeConfig): void {
  const fonts = theme.fonts;
  const ink = bareTextColor(theme);
  const paint = (p: Paint) => (p.dim ? dimColor(p.color, theme) : p.color);

  if (lay.title) {
    dt.text([{ text: lay.title, fontSize: 13, fontFace: fonts.heading, color: ink, bold: true }],
      { x: lay.x0 - 0.4, y: lay.titleY, w: lay.x1 - lay.x0 + 0.4, h: 0.36 }, { align: "center", valign: "middle", shrink: true });
  }
  paintAxes(dt, lay, theme);

  for (const a of lay.areas) {
    if (a.upper.length < 2) continue;
    const ring = [...a.upper, ...[...a.lower].reverse()];
    dt.path?.([...ring.map((p, i) => ({ op: i ? "L" as const : "M" as const, x: p.x, y: p.y })), { op: "Z" as const }], { fill: paint(a) });
  }
  for (const b of lay.bars) {
    dt.shape("rect", { x: b.x, y: b.y, w: b.w, h: b.h }, { fill: paint(b), line: { color: paint(b), width: 0 } });
  }
  // line series: segments + dots
  for (const pl of lay.polylines) {
    dt.beginGroup();
    if (pl.over) for (let i = 1; i < pl.pts.length; i++) dt.line(pl.pts[i - 1], pl.pts[i], { color: pageColor(theme), width: LINE_PT + 2 * LINE_EDGE_PT, arrow: false });
    for (let i = 1; i < pl.pts.length; i++) {
      dt.line(pl.pts[i - 1], pl.pts[i], { color: paint(pl), width: LINE_PT, arrow: false });
    }
    for (const p of pl.pts) {
      dt.shape("circle", { x: p.x - 0.05, y: p.y - 0.05, w: 0.1, h: 0.1 }, { fill: paint(pl), line: { color: "#FFFFFF", width: 1 } });
    }
    dt.endGroup();
  }
  if (lay.marks) paintTargets(dt, lay.marks, theme);
  for (const v of lay.values) {
    if (v.plate) dt.shape("rect", plateOf(v), { fill: pageColor(theme), line: { color: pageColor(theme), width: 0 } });
    dt.text([{ text: v.text, fontSize: v.pt, fontFace: fonts.body, color: v.says ? endColor(v.says.color, v.says.dim, theme) : v.on ? pieLabelInk(paint(v.on), theme) : ink, bold: v.bold ?? false }],
      { x: v.x, y: v.y, w: v.w, h: v.h }, { align: v.align, valign: "middle", tight: true });
  }

  // category names
  for (const xl of lay.xlabels) {
    const box = xl.y === undefined
      ? { x: xl.x - NAME_LINE_MAX / 2, y: lay.yBot + 0.04, w: NAME_LINE_MAX, h: 0.26 + ((xl.lines?.length ?? 1) - 1) * NAME_LINE_H }
      : { x: xl.x - lay.horizontal!.labelW, y: xl.y - 0.13, w: lay.horizontal!.labelW - 0.06, h: 0.26 };
    dt.text((xl.lines ?? [xl.label]).map((text) => ({ text, fontSize: NAME_PT, fontFace: fonts.body, color: ink, bold: false })), box, { align: xl.y === undefined ? "center" : "right", valign: "middle", shrink: true });
  }

  // legend (multi-series only)
  lay.legend.forEach((lg) => {
    const { x: lx, y: ly } = lg;
    const color = paint(lg);
    dt.beginGroup();
    if (lg.kind === "target") {
      dt.shape("rect", { x: lx, y: ly + 0.12, w: 0.2, h: TARGET_THICK }, { fill: ink, line: { color: ink, width: 0 } });
    } else if (lg.kind !== "line") {
      dt.shape("rect", { x: lx, y: ly + 0.04, w: 0.2, h: 0.16 }, { fill: color, line: { color, width: 0 } });
    } else {
      dt.line({ x: lx, y: ly + 0.12 }, { x: lx + 0.2, y: ly + 0.12 }, { color, width: 2, arrow: false });
      dt.shape("circle", { x: lx + 0.06, y: ly + 0.07, w: 0.1, h: 0.1 }, { fill: color, line: { color: "#FFFFFF", width: 1 } });
    }
    dt.text([{ text: lg.label, fontSize: 9, fontFace: fonts.body, color: ink, bold: false }],
      { x: lx + LEGEND_KEY_W, y: ly, w: lg.w, h: 0.26 }, { align: "left", valign: "middle", shrink: true });
    dt.endGroup();
  });
  if (lay.marks) {
    paintEnds(dt, lay.marks, theme);
    paintOverlay(dt, lay.marks, theme);
  }
}
