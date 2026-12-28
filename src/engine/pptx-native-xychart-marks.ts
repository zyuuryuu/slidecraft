/**
 * pptx-native-xychart-marks.ts — #1126, #1129: what the marks of xychart-marks are in a native chart. Data stays data:
 * a target's mark and a range are bars on a base without a fill, a line's name is the label of its last point, and a
 * value that made way takes PowerPoint's label position for that place. Lines at a value, the growth arrow and the
 * notes become shapes inside the chart. The plot area is fixed at the painter's, so all of it stays in place.
 * Pure logic (R2).
 */
import type { XyChart } from "./schema";
import { type ThemeConfig, bareTextColor } from "./theme";
import { estTextWidth } from "./draw-target";
import { fadesOf, ownBarColor, type XychartLayout } from "./diagram-xychart";
import { valueAxisNames } from "./xychart-axes-paint";
import { pieLabelInk } from "./diagram-pie";
import { dimColor } from "./series-colors";
import { AXIS_PT, hex, type NativeChart, type NativeChartSeries, type SeriesFormat, type SeriesLabels } from "./pptx-native-chart-base";
import { axisFormat, barSpans, edgeToEdge, hasExtras, isDim, isHorizontal, isRight, labelDecimals, labelFormat, rightRange, withMinus, xychartRange, type ValueRange } from "./xychart-data";
import { inked } from "./xychart-labels";
import { TARGET_THICK, targetAlone } from "./xychart-marks";
import { endColor, pageColor } from "./xychart-marks-paint";

interface Bar { kind: "bar"; color: string; data: NativeChartSeries; format: SeriesFormat; second?: boolean }
type Label = (o: Partial<SeriesLabels>) => SeriesLabels;

/** The value axis' numbers on an axis that has only a part of the height. */
export function partFormat(r: ValueRange): string {
  const near = (r.step ?? 1) * 0.001;
  const n = axisFormat(r);
  if (r.shownTo !== undefined) return `[>${+(r.shownTo + near).toPrecision(6)}]"";${n}`; // a condition leaves no part for numbers below 0: their sign is PowerPoint's
  if (r.shownFrom !== undefined && r.ymin < 0) return r.shownFrom > 0 ? `${n};;` : `${n};;${n}`; // rightRange: no other tick above 0 is hidden
  return r.shownFrom !== undefined ? `[<${+(r.shownFrom - near).toPrecision(6)}]"";${n}` : withMinus(n);
}

/** A target per category: a bar as long as the target, of which only the end shows. Null when some are above 0 and some
 *  below. A bar the same slot has only one of shares its axis with it; otherwise the marks span all bars of the slot, on
 *  the second pair of axes. */
export function targetMark(x: XyChart, si: number, lay: XychartLayout, theme: ThemeConfig): Bar | null {
  const s = x.series[si];
  const { ymin, ymax } = xychartRange(x);
  const sideways = isHorizontal(x);
  const values = s.values.slice(0, x.categories.length);
  const base = Math.min(ymax, Math.max(ymin, 0));
  const down = values.every((v) => v < base);
  if (values.some((v) => (v < base) !== down)) return null;
  const ink = bareTextColor(theme);
  // the painter lists the marks series by series
  const first = x.series.slice(0, si).filter((o) => o.kind === "target").reduce((n, o) => n + Math.min(o.values.length, x.categories.length), 0);
  const box = lay.marks?.targets[first];
  if (!box) return null;
  return {
    kind: "bar", ...(targetAlone(x) ? {} : { second: true }), color: hex(isDim(x, si) ? dimColor(ink, theme) : ink),
    data: { name: s.name || `target ${si + 1}`, labels: x.categories, values },
    format: { mark: { size: +(((ymax - ymin) * TARGET_THICK) / (sideways ? lay.x1 - lay.x0 : lay.yBot - lay.yTop)).toPrecision(5), back: !down, widthPt: (sideways ? box.h : box.w) * 72 } },
  };
}

/** From the low to the high value: a base without a fill, and the range on it. */
export function rangeBars(x: XyChart, lay: XychartLayout, color: string, theme: ThemeConfig, label: Label): Bar[] {
  const spans = barSpans(x);
  const [low] = x.series.filter((s) => s.kind === "bar");
  const inside = lay.values.some((v) => v.on);
  const texts = Object.fromEntries(spans.map((b, i) => [b.ci, lay.values[i]?.text ?? ""]));
  const dims = spans.flatMap((b) => {
    const own = ownBarColor(x, b.ci, theme.figure?.accents);
    return b.dim || own ? [[b.ci, b.dim ? fadesOf(lay, theme)(own ?? color) : own ?? color] as const] : [];
  });
  const bar = (name: string, values: number[], c: string, format: SeriesFormat): Bar => ({ kind: "bar", color: hex(c), data: { name, labels: x.categories, values }, format });
  const size = (b: (typeof spans)[number]) => +(b.to - b.from).toPrecision(12);
  return [
    bar(low.name || "下限", spans.map((b) => b.from), "FFFFFF", { hidden: true }),
    bar("幅", spans.map(size), color, {
      ...(dims.length ? { pointColors: Object.fromEntries(dims.map(([i, c]) => [i, hex(c)])) } : {}),
      ...(x.labels && inside ? { labels: label({ position: "ctr", pointTexts: texts, color: hex(pieLabelInk(color, theme)), pointColors: Object.fromEntries(dims.map(([i, c]) => [i, hex(pieLabelInk(c, theme))])) }) } : {}),
    }),
    ...(x.labels && !inside ? [bar("文字", spans.map(size), "FFFFFF", { hidden: true, labels: label({ position: "inBase", pointTexts: texts }) })] : []),
  ];
}

/** The labels of series `si` at the painter's places: values that made way, and the name at the end of a line. */
export function placedLabels(x: XyChart, si: number, lay: XychartLayout, own: SeriesLabels | undefined, theme: ThemeConfig, label: Label): SeriesLabels | undefined {
  const end = lay.marks?.ends.find((e) => e.si === si);
  if (!own && !end) return undefined;
  const base = own ?? label({ position: "r" });
  const right = isRight(x, si);
  const moved = lay.values.filter((v) => v.place && v.of?.si === si);
  const ink = (on: { color: string; dim?: boolean }) => hex(pieLabelInk(on.dim ? fadesOf(lay, theme)(on.color) : on.color, theme));
  const places = Object.fromEntries(moved.map((v) => [v.of!.ci, v.place!]));
  const colors = Object.fromEntries(moved.flatMap((v) => (v.on ? [[v.of!.ci, ink(v.on)]] : [])));
  const mine = lay.values.filter((v) => v.of?.si === si);
  const plates = mine.filter((v) => v.plate).map((v) => v.of!.ci);
  const said = mine.find((v) => v.says)?.says;
  const { w, h } = frameOf(lay);
  const point = end && lay.polylines.find((p) => p.si === si)?.pts[end.ci];
  return {
    ...base,
    ...(right ? { format: labelFormat(labelDecimals(x, true)) } : {}),
    ...(said ? { color: hex(endColor(said.color, said.dim, theme)) } : {}),
    ...(plates.length ? { plates: { color: hex(pageColor(theme)), points: plates } } : {}),
    ...(moved.length || end ? {
      pointPositions: { ...base.pointPositions, ...places, ...(end ? { [end.ci]: "r" as const } : {}) },
      pointColors: { ...base.pointColors, ...colors, ...(end ? { [end.ci]: hex(endColor(end.color, end.dim, theme)) } : {}) },
    } : {}),
    ...(end && point ? {
      named: { point: end.ci, only: !own, bold: !end.dim },
      shiftX: { [end.ci]: +((end.x - 0.08 - point.x) / w).toFixed(5) },
      shiftY: { [end.ci]: +((end.y + end.h / 2 - point.y) / h).toFixed(5) },
    } : {}),
  };
}

/** The numbers of a stacked series at the painter's places (stacked-values): beside the bar where the piece is thin,
 *  none where there is no room. A moved label is counted from the middle of its piece. */
export function asideLabels(si: number, lay: XychartLayout, own: SeriesLabels | undefined, theme: ThemeConfig): SeriesLabels | undefined {
  const aside = lay.values.flatMap((v) => (v.aside && v.piece?.si === si ? [{ v, ci: v.piece.ci, from: v.beside! }] : []));
  const none = lay.unwritten.filter((u) => u.si === si).map((u) => u.ci);
  if (!own || (!aside.length && !none.length)) return own;
  const { w, h } = frameOf(lay);
  const each = <T>(of: (a: (typeof aside)[number]) => T) => Object.fromEntries(aside.map((a) => [a.ci, of(a)]));
  return {
    ...own,
    shiftX: { ...own.shiftX, ...each(({ v, from }) => { const t = inked(v); return +((t.x + t.w / 2 - from.x) / w).toFixed(5); }) },
    shiftY: { ...own.shiftY, ...each(({ v, from }) => +((v.y + v.h / 2 - from.y) / h).toFixed(5)) },
    pointColors: { ...own.pointColors, ...each(({ v }) => hex(endColor(v.says!.color, v.says!.dim, theme))) },
    pointFormats: { ...own.pointFormats, ...Object.fromEntries(none.map((ci) => [ci, ";;;"])) },
  };
}

const frameOf = (lay: XychartLayout) => ({ x: lay.bbox.minX, y: lay.bbox.minY, w: lay.bbox.maxX - lay.bbox.minX, h: lay.bbox.maxY - lay.bbox.minY });

/** The plot area as a share of the chart's frame. */
export function plotShare(lay: XychartLayout) {
  const f = frameOf(lay);
  return { x: (lay.x0 - f.x) / f.w, y: (lay.yTop - f.y) / f.h, w: (lay.x1 - lay.x0) / f.w, h: (lay.yBot - lay.yTop) / f.h };
}

/** The parts of the native chart that hold the marks; nothing for a chart without any. `second` = the drawn order of
 *  the series on the second pair of axes. */
export function marksOf(x: XyChart, lay: XychartLayout, second: number[], theme: ThemeConfig): Partial<NativeChart> & { layout?: { x: number; y: number; w: number; h: number } } {
  const thin = lay.values.some((v) => v.aside); // the numbers beside the bars need the painter's plot
  if (!hasExtras(x) && !thin) return {};
  const f = frameOf(lay);
  const at = (px: number, py: number) => ({ x: (px - f.x) / f.w, y: (py - f.y) / f.h });
  const left = xychartRange(x);
  const right = rightRange(x);
  const width = (t: string) => estTextWidth(t, AXIS_PT) / 72;
  const sideways = isHorizontal(x);
  return {
    layout: plotShare(lay),
    ...(edgeToEdge(x) ? { edgeToEdge: true } : {}),
    ...(second.length ? {
      secondAxis: {
        series: second, min: right?.ymin ?? left.ymin, max: right?.ymax ?? left.ymax,
        ...(right ? { shown: { step: right.step, format: partFormat(right) } } : {}),
      },
    } : {}),
    ...(x.xlabel ? { categoryName: { text: x.xlabel, ...(sideways ? at(lay.x0 - 0.06 - width(x.xlabel), lay.headY - 0.25) : at((lay.x0 + lay.x1 - width(x.xlabel)) / 2, lay.yBot + 0.28 + lay.nameDrop)) } } : {}),
    ...(lay.marks ? { drawing: { frame: f, marks: lay.marks, names: valueAxisNames(lay), theme } } : {}),
  };
}
