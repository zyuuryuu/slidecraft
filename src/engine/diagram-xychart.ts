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
import { estTextWidth, type DrawTarget } from "./draw-target";
import { SLIDE_W, SLIDE_H } from "./layout-engine";
import { LEGEND_KEY_W, LEGEND_NAME_MAX, LEGEND_PITCH, NAME_LINE_H, NAME_LINE_MAX, NAME_PT, nameLines } from "./chart-names";
import { pieLabelInk } from "./diagram-pie";
import { BUILTIN_STEPS, dimColor, dimSet, type StepColors } from "./series-colors";
import {
  areaBands, barSpans, barStyle, drawnSeries, edgeToEdge, hasExtras, isDim, isHorizontal, isRight, isZeroBar, decimalsOf, hidesAxis, labelDecimals, labelText, niceCeil, oneBarEach,
  rangeOnPlot, rightRange, stackTotals, withinCategories, type ValueRange,
} from "./xychart-data";
import { legendSeries } from "./xychart-extras";
import { stackedValues, type StackPiece, type Unwritten } from "./stacked-values";
import { LEGEND_ROW, VALUE_H, VALUE_MIN_PT, VALUE_PT, axisNameRows, headroom, leftOf, legendItems, legendName, nameWidth, largestFrame, rightOf, ticksBelow } from "./xychart-frame";
import { underHeight } from "./xychart-table";
import { colorsByName, ownColor, type Accents } from "./chart-own-colors";
import { BAR_FILL, TARGET_THICK, barsShare, marksHeadroom, placeMarks, type XyMarks } from "./xychart-marks";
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
  /** The numbers and the line of the value axis are left out. */
  noTicks?: boolean;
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
  /** #1223: numbers of thin stacked pieces that found no room. */
  unwritten: Unwritten[];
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

/** The colours of the series: the given ones, then the palette's (chart-own-colors). */
export const xySeriesColors = (x: XyChart, palette: readonly string[], accents?: Accents): readonly string[] =>
  colorsByName(palette, x.series.map((s) => s.name), x.series.map((_, si) => !isDim(x, si)), x.colors, accents);
/** The colour given to a category, where its bar is the only one or one step of a run. */
export const ownBarColor = (x: XyChart, ci: number, accents?: Accents): string | undefined => (oneBarEach(x) ? ownColor(x.colors, x.categories[ci], accents) : undefined);

/** @param fit the region the chart will be fitted into (inches). Given → laid out for that size, so the text is
 *    readable there (#918, figure-text). Omitted → the full-slide layout, unchanged. */
export function computeXychartLayout(spec: DiagramSpec, contentTop: number, fit?: { w: number; h: number; textPt?: number; pinned?: boolean }, palette: readonly string[] = SERIES_COLORS, steps: StepColors = BUILTIN_STEPS, accents?: Accents): XychartLayout {
  const x = spec.xychart && withinCategories(spec.xychart);
  const cats = x?.categories ?? [];
  const series = x ? drawnSeries(x) : [];
  const n = Math.max(1, cats.length || Math.max(0, ...series.map((s) => s.values.length))); // #1090: unnamed items keep their place
  const sideways = !!x && isHorizontal(x);
  const style = x ? barStyle(x) : "clustered";

  const colors = x ? xySeriesColors(x, palette, accents) : palette;

  // vertical block, centred so the chart clears the slide title/subtitle
  const whole = fit && computeXychartLayout(spec, contentTop);
  const pinnedTicks = whole && fit?.pinned ? Math.max(0, ...whole.yticks.map((t) => estTextWidth(t.label, 9) / 72)) : undefined;
  const best = fit && whole && largestFrame(spec, contentTop, fit, whole.bbox, pinnedTicks);
  const chartW = best?.chartW ?? SLIDE_W;
  const over = marksHeadroom(x, sideways, chartW);
  const titleH = (spec.title ? 0.4 : 0.08) + headroom(x) + over + (sideways ? axisNameRows(x).above : 0);
  const legendH = legendItems(x) ? 0.42 : 0.0;
  const avail = SLIDE_H - contentTop - 0.3;
  const blockH = Math.min(avail, 5.0);
  const top = contentTop + Math.max(0, (avail - blockH) / 2);
  const nameBelow = axisNameRows(x).below;

  const frame = best?.frame;
  const x0 = frame?.x0 ?? 0.1 + leftOf(x);
  const x1 = frame?.x1 ?? SLIDE_W - 0.2 - rightOf(x, chartW);
  const underH = underHeight(x, (x1 - x0) / n);
  const yTop = frame?.yTop ?? top + titleH;
  const yBot = frame?.yBot ?? top + blockH - 0.42 - legendH - nameBelow - underH; // leave room for x labels + legend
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
  const noTicks = hidesAxis(x);
  for (let v = ymin; !noTicks && v <= (range.shownTo ?? ymax) + 1e-9; v += step) {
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
  // a waterfall's numbers are read one by one, so each is written as it is given
  const write = (v: number, signed = false) => labelText(v, style === "waterfall" ? decimalsOf(v) : decimals, signed);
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
  const pieces: StackPiece[] = [];
  const rangeInside = !!x && style === "range" && sideways && barSpans(x).every((b) => xToPix(clamp(b.to)) - xToPix(clamp(b.from)) > estTextWidth(`${write(b.from)}〜${write(b.to)}`, VALUE_PT) / 72 + 0.1);
  for (const b of x ? barSpans(x) : []) {
    if (style !== "clustered" && b.from === b.to) continue;
    const groupW = slotW * barsShare(x!);
    const barW = groupW / b.slots;
    const start = slotAt(b.ci) - groupW / 2 + (b.slot + (1 - BAR_FILL) / 2) * barW;
    const w = barW * BAR_FILL;
    const paint: Paint = { color: (x && ownBarColor(x, b.ci, accents)) ?? (b.role ? steps[b.role] : colors[b.si % colors.length]), ...(b.dim ? { dim: true } : {}) };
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
      pieces.push({ si: b.si, ci: b.ci, rect, paint, text: write(b.value) });
    }
  }
  for (const t of x ? stackTotals(x) : []) {
    atEnd(write(t.value), slotAt(t.ci), slotW, sideways ? xToPix(clamp(t.at)) : yToPix(clamp(t.at)), true, true);
  }
  const stack = stackedValues(pieces, { sideways, plot: sideways ? { lo: x0, hi: x1 } : { lo: yTop, hi: yBot }, frame: sideways ? { lo: yTop, hi: yBot } : { lo: x0, hi: frame?.bbox.maxX ?? SLIDE_W - 0.2 }, pt: VALUE_PT, h: VALUE_H, others: values });
  values.push(...stack.values);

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

  const under = yBot + ticksBelow(x) + nameBelow + nameDrop;
  const legendY = under + underH;
  const { pitch, perRow } = frame?.legend ?? { pitch: LEGEND_PITCH, perRow: Infinity };
  const legend = (x ? legendSeries(x) : []).map((gi, i): XychartLayout["legend"][number] => {
    return { x: x0 + (i % perRow) * pitch, w: Math.min(LEGEND_NAME_MAX, pitch - LEGEND_KEY_W), y: legendY + Math.floor(i / perRow) * LEGEND_ROW, color: colors[gi % colors.length], ...dimSeries(gi), label: legendName(x!, gi), kind: series[gi].kind };
  });

  let marks: XyMarks | undefined;
  if (x && hasExtras(x)) {
    const at = (v: number, si?: number) => (sideways ? xToPix(clamp(v)) : yToPix(v, si));
    ({ marks, values } = placeMarks(x, { x0, x1, yTop, yBot, sideways, slotAt, slotW, at, ceiling: yTop - headroom(x) - over + 0.02, chartW, left: (frame?.bbox.minX ?? 0.1), namesW: sideways ? nameWidth(cats) : 0, under, colors, own: (ci) => ownBarColor(x, ci, accents), bars, polylines, values }));
  } else if (x?.labels && polylines.length) {
    values = clearValues(values, { blocks: [], bars, lines: polylines });
  }
  const right: XychartLayout["right"] = other && { name: x.ylabel2 ?? "", ticks: [], apart: range.shownTo !== undefined };
  for (let v = other?.shownFrom ?? other?.ymin ?? 0; other && v <= other.ymax + 1e-9; v += other.step) right?.ticks.push({ y: yBot - ((v - other.ymin) / (other.ymax - other.ymin)) * (yBot - yTop), label: tickText(v) });

  return {
    ...(right ? { right } : {}), ...(marks ? { marks } : {}), headY: yTop - over - (right && frame ? headroom(x) : 0),
    x0, x1, yTop, yBot, yBase, nameDrop, yticks, range, ...(noTicks ? { noTicks } : {}), grid: !x?.labels && !right?.apart, bars, areas, polylines, xlabels, values, unwritten: stack.unwritten, legend, title: spec.title, titleY: frame?.titleY ?? yTop - headroom(x) - over - 0.42, ylabel: x?.ylabel ?? "", xlabel: x?.xlabel ?? "",
    ...(sideways ? { horizontal: { xBase: xToPix(Math.max(ymin, base)), labelW: nameWidth(cats) } } : {}),
    bbox: frame?.bbox ?? { minX: 0.1, minY: top - 0.05, maxX: SLIDE_W - 0.2, maxY: (legend.length ? legendY + 0.3 : under + underH + 0.03) },
  };
}

/** The fills of what is out of the highlight, in the shapes and in the native chart. */
export const fadesOf = (lay: Pick<XychartLayout, "bars" | "areas">, theme: ThemeConfig) => dimSet([...lay.bars, ...lay.areas].flatMap((p) => (p.dim ? [p.color] : [])), theme);

export function paintXychart(dt: DrawTarget, lay: XychartLayout, theme: ThemeConfig): void {
  const fonts = theme.fonts;
  const ink = bareTextColor(theme);
  const fade = fadesOf(lay, theme);
  const paint = (p: Paint, thin = false) => (!p.dim ? p.color : thin ? dimColor(p.color, theme, true) : fade(p.color));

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
      dt.line(pl.pts[i - 1], pl.pts[i], { color: paint(pl, true), width: LINE_PT, arrow: false });
    }
    for (const p of pl.pts) {
      dt.shape("circle", { x: p.x - 0.05, y: p.y - 0.05, w: 0.1, h: 0.1 }, { fill: paint(pl, true), line: { color: "#FFFFFF", width: 1 } });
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
    const color = paint(lg, lg.kind === "line");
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
