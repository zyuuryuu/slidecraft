/**
 * pptx-native-xychart.ts — DiagramSpec(xychart) → a native PowerPoint chart (#554, #1062): bars side by side,
 * stacked, 100 %, waterfall or sideways, lines, areas, value labels and the highlight.
 *
 * What PowerPoint has is used as it is (barGrouping, data labels, point fills). Three things it lacks in this chart
 * format are built the way people build them by hand: the sum over a stacked bar and a waterfall's values are the
 * labels of a series without a fill on top, and a waterfall's steps stand on a series without a fill. Those series
 * are named, and their numbers are in the workbook.
 *
 * The amounts come from xychart-data, as in the painter (R8). Pure logic (R2).
 */
import type PptxGenJS from "pptxgenjs";
import type { DiagramSpec, XyChart } from "./schema";
import { type ThemeConfig, bareTextColor } from "./theme";
import { pieLabelInk } from "./diagram-pie";
import type { FigureBox } from "./draw-target";
import { SERIES_COLORS as XY_COLORS, computeXychartLayout, fadesOf, ownBarColor, xySeriesColors } from "./diagram-xychart";
import { BUILTIN_STEPS, dimColor } from "./series-colors";
import { AXIS_PT, baseOptions, hex, type NativeChart, type NativeChartPart, type NativeChartSeries, type SeriesFormat, type SeriesLabels } from "./pptx-native-chart-base";
import { barSpans, barStyle, hasExtras, isDim, isHorizontal, isRight, isZeroBar, decimalsOf, hidesAxis, labelDecimals, labelFormat, rightRange, stackTotals, withinCategories, type ValueRange, type WaterfallRole } from "./xychart-data";
import { marksOf, partFormat, asideLabels, placedLabels, plotShare, rangeBars, targetMark } from "./pptx-native-xychart-marks";
import { BAR_FILL, barsShare, targetAlone } from "./xychart-marks";
import { LINE_PT } from "./xychart-labels";
import { pageColor } from "./xychart-marks-paint";
import { accentsOn } from "./chart-own-colors";

/** 軸を持つ種（bar / line）の軸書式: 値軸の範囲・軸タイトル・目盛文字・破線グリッド（painter と同色）。 */
function axisOptions(x: XyChart, theme: ThemeConfig, range: ValueRange): PptxGenJS.IChartOpts { // #1057: the painter's range, and its step
  const unit = barStyle(x) === "percent" ? 100 : 1; // PowerPoint's 100 % axis runs from 0 to 1
  const ink = hex(bareTextColor(theme));
  const font = theme.fonts.body;
  return {
    catAxisLabelColor: ink,
    catAxisLabelFontFace: font,
    catAxisLabelFontSize: AXIS_PT,
    valAxisLabelColor: ink,
    valAxisLabelFontFace: font,
    valAxisLabelFontSize: AXIS_PT,
    valAxisMinVal: range.ymin / unit,
    ...(x.ymax !== undefined || range.step ? { valAxisMaxVal: (range.step ? range.ymax : x.ymax!) / unit } : {}),
    ...(range.step ? { valAxisMajorUnit: range.step / unit } : {}),
    ...(hidesAxis(x) ? { valAxisHidden: true } : {}),
    valAxisLabelFormatCode: unit > 1 ? "0%" : partFormat(range),
    ...(range.ymin < 0 ? { catAxisLabelPos: "low" as const } : {}), // under the plot like the painter, not over the bars
    showCatAxisTitle: !!x.xlabel,
    ...(x.xlabel ? { catAxisTitle: x.xlabel, catAxisTitleColor: ink, catAxisTitleFontFace: font, catAxisTitleFontSize: AXIS_PT } : {}),
    showValAxisTitle: !!x.ylabel,
    ...(x.ylabel ? { valAxisTitle: x.ylabel, valAxisTitleColor: ink, valAxisTitleFontFace: font, valAxisTitleFontSize: AXIS_PT } : {}),
    valGridLine: range.shownTo !== undefined || x.labels ? { style: "none" } : { color: hex(theme.diagram_style.edge_color), style: "dash", size: 0.5 },
    catGridLine: { style: "none" },
  };
}

const BAR_OPTS: PptxGenJS.IChartOpts = { barDir: "col", barGrouping: "clustered", barGapWidthPct: 50 };
const LINE_OPTS: PptxGenJS.IChartOpts = { lineSize: LINE_PT, lineDataSymbol: "circle", lineDataSymbolSize: 7 };
const AREA_OPTS: PptxGenJS.IChartOpts = { lineSize: 0 };

const AREA_EDGE_SHIFT = 0.025;

interface Drawn {
  kind: "bar" | "line" | "area"; color: string; data: NativeChartSeries; format: SeriesFormat;
  /** #1126: on the second pair of axes: a line read on the right, or a part of a target's mark (a bar). */
  second?: boolean;
}

/** Drawing order of the chart types in one plot: areas at the back, lines in front. */
const ORDER = ["area", "bar", "line"] as const;

const present = (f: SeriesFormat) => Object.values(f).some((v) => v !== undefined);

const isMark = (s: Drawn) => !!s.second && s.kind === "bar";
const drawingOrder = (drawn: readonly Drawn[]) => [...ORDER.flatMap((k) => drawn.filter((s) => s.kind === k && !isMark(s))), ...drawn.filter(isMark)];

/** Gap between the marks of targets that span all bars of a category, as between the bars. */
const MARK_GAP = 50;

/** The series in drawing order → one chart, or one part per type when they are mixed. */
function assemble(drawn: readonly Drawn[], options: PptxGenJS.IChartOpts, bar: PptxGenJS.IChartOpts, area: PptxGenJS.IChartOpts): NativeChart {
  const own = { bar, line: LINE_OPTS, area };
  const data = drawn.map((s) => s.data);
  const marks = drawn.filter(isMark);
  const inOrder = drawingOrder(drawn);
  const formats = Object.fromEntries(inOrder.flatMap((s, i) => (present(s.format) ? [[i, s.format]] : [])));
  const series = Object.keys(formats).length ? { series: formats } : {};
  const kinds = ORDER.filter((k) => drawn.some((s) => s.kind === k && !isMark(s)));
  if (kinds.length === 1 && !drawn.some((s) => s.second)) return { type: kinds[0], data, options: { ...options, ...own[kinds[0]], chartColors: drawn.map((s) => s.color) }, ...series };
  return {
    type: "combo",
    data,
    options,
    ...series,
    // One line part PER line series, its colour list filled with that one colour: in a multi-type chart
    // PptxGenJS strokes a line by its index WITHIN the part but fills its marker by its index across ALL
    // parts (and picks Math.random() when that overruns the list) — a uniform list makes both the same colour
    // and keeps the chart XML deterministic.
    parts: [...kinds, ...(marks.length ? ["marks" as const] : [])].flatMap((k): NativeChartPart[] => {
      if (k === "marks") return [{ type: "bar", data: marks.map((s) => s.data), options: { ...bar, barGrouping: "clustered", barOverlapPct: 100, barGapWidthPct: MARK_GAP, chartColors: marks.map((s) => s.color) } }];
      const of = drawn.filter((s) => s.kind === k && !isMark(s));
      if (k === "line") return of.map((s) => ({ type: k, data: [s.data], options: { ...LINE_OPTS, chartColors: drawn.map(() => s.color) } }));
      return [{ type: k, data: of.map((s) => s.data), options: { ...own[k], chartColors: of.map((s) => s.color) } }];
    }),
  };
}

const byPoint = <T>(entries: [number, T][]): Record<number, T> | undefined => (entries.length ? Object.fromEntries(entries) : undefined);

/** Steps from total to total: a base without a fill, one series per kind of step (so each keeps its colour when the
 *  data is edited), and the values above. Below 0 a stacked base cannot hold them — null, drawn as shapes. */
function waterfall(x: XyChart, theme: ThemeConfig, fade: (color: string) => string, label: (o: Partial<SeriesLabels>) => SeriesLabels): Drawn[] | null {
  const spans = barSpans(x);
  if (spans.some((b) => b.from < 0 || b.to < 0)) return null;
  const labels = x.categories;
  const size = (b: (typeof spans)[number]) => +Math.abs(b.to - b.from).toPrecision(12);
  const bar = (name: string, values: number[], color: string, format: SeriesFormat): Drawn => ({ kind: "bar", color, data: { name, labels, values }, format });
  const step = (role: WaterfallRole, name: string): Drawn => {
    const color = (theme.figure?.steps ?? BUILTIN_STEPS)[role];
    const dims = spans.flatMap((b): [number, string][] => {
      const own = ownBarColor(x, b.ci, accentsOn(theme));
      return b.role === role && (b.dim || own) ? [[b.ci, hex(b.dim ? fade(own ?? color) : own ?? color)]] : [];
    });
    return bar(name, spans.map((b) => (b.role === role ? size(b) : 0)), hex(color), { pointColors: byPoint(dims) });
  };
  const signs = spans.flatMap((b): [number, string][] => ([[b.ci, labelFormat(decimalsOf(b.value), b.role === "total" ? undefined : b.role === "down" ? "-" : "+")]]));
  const values = label({ position: "inBase", pointFormats: byPoint(signs) });
  return [
    bar("土台", spans.map((b) => Math.min(b.from, b.to)), "FFFFFF", { hidden: true }),
    step("total", "合計"), step("up", "増加"), step("down", "減少"),
    ...(x.labels ? [bar("値", spans.map(size), "FFFFFF", { hidden: true, labels: values })] : []),
  ];
}

/** @param region the box the figure is fitted into, as for the painter: a chart with marks takes its places from there. */
export function xyChart(spec: DiagramSpec, theme: ThemeConfig, contentTop = 0.8, region?: FigureBox): NativeChart | null {
  const x = spec.xychart && withinCategories(spec.xychart);
  if (!x || x.series.length === 0 || x.categories.length === 0) return null;
  const labels = x.categories;
  const palette = xySeriesColors(x, theme.figure?.series ?? XY_COLORS, accentsOn(theme));
  const style = barStyle(x);
  const stacked = style === "stacked" || style === "percent";
  if (style === "percent" && x.series.some((s) => s.kind === "line")) return null; // a line has no place on a 0-1 axis
  const right = rightRange(x);
  const lay = computeXychartLayout(spec, contentTop, region, theme.figure?.series, theme.figure?.steps, accentsOn(theme));
  const fade = fadesOf(lay, theme);
  const targets = x.series.some((s) => s.kind === "target");
  if (targets && (style === "percent" || (right && !targetAlone(x)))) return null; // the marks need the second pair of axes themselves
  if (targets && x.series.some((s, si) => s.kind === "target" && !targetMark(x, si, lay, theme))) return null;
  const range = style === "range" ? barSpans(x) : [];
  if (range.some((b) => b.from < 0)) return null; // like a waterfall below 0
  const decimals = labelDecimals(x);
  const label = (o: Partial<SeriesLabels>): SeriesLabels => ({ format: labelFormat(decimals), color: hex(bareTextColor(theme)), font: theme.fonts.body, ...o });
  const sideways = isHorizontal(x);
  const bar: PptxGenJS.IChartOpts = {
    ...BAR_OPTS,
    ...((hasExtras(x) || lay.values.some((v) => v.aside)) && Math.max(1, ...barSpans(x).map((b) => b.slots)) === 1 ? { barGapWidthPct: Math.round(100 / (barsShare(x) * BAR_FILL) - 100) } : {}), // the painter's bars, where something stands beside them
    ...(sideways ? { barDir: "bar" } : {}),
    ...(targets && targetAlone(x) ? { barOverlapPct: 100 } : {}), // the marks lie on the bars
    ...(style === "percent" ? { barGrouping: "percentStacked" } : style !== "clustered" ? { barGrouping: "stacked" } : {}),
  };
  const area: PptxGenJS.IChartOpts = { ...AREA_OPTS, ...(stacked ? { barGrouping: "stacked" } : {}) };
  const options = (legend: boolean): PptxGenJS.IChartOpts => ({
    ...baseOptions(theme, spec.title, legend ? "b" : null),
    ...axisOptions(x, theme, lay.range),
  });

  /** The chart of these series, with its plot area and marks at the painter's places when it has any. */
  const finish = (drawn: readonly Drawn[], opts: PptxGenJS.IChartOpts): NativeChart => {
    const second = drawingOrder(drawn).flatMap((s, i) => (s.second ? [i] : []));
    const { layout: marked, ...marks } = marksOf(x, lay, second, theme);
    const layout = marked ?? (region?.pinned ? plotShare(lay) : undefined);
    return { ...assemble(drawn, layout ? { ...opts, layout } : opts, bar, area), ...marks, ...(lay.nameDrop > 0 ? { levelNames: lay.xlabels.map((l) => l.lines ?? [l.label]) } : {}) };
  };

  const firstOnTop = sideways ? { firstOnTop: true } : {};
  if (style === "waterfall") {
    const drawn = waterfall(x, theme, fade, label);
    return drawn && { ...finish(drawn, options(false)), ...firstOnTop };
  }

  const plain = (s: XyChart["series"][number], si: number): Drawn => {
    const values = s.values.slice(0, labels.length);
    const own = palette[si % palette.length];
    const paint = !isDim(x, si) ? own : s.kind === "line" ? dimColor(own, theme, true) : fade(own);
    const points = s.kind !== "bar" ? [] : values.flatMap((_, ci): [number, string][] => {
      const base = ownBarColor(x, ci, accentsOn(theme)) ?? own;
      const shown = isDim(x, si, ci) ? fade(base) : base;
      return shown === paint ? [] : [[ci, shown]];
    });
    const onFill = s.kind === "area" || (s.kind === "bar" && stacked);
    const zeros = s.kind === "bar" ? values.flatMap((v, ci) => (isZeroBar(x, v) ? [ci] : [])) : [];
    const numbers = !x.labels ? (zeros.length ? label({ format: "0", position: "outEnd", only: zeros }) : undefined) : label({
      ...(s.kind === "line" ? { position: "t" as const } : s.kind === "bar" ? { position: stacked ? "ctr" as const : "outEnd" as const } : {}),
      // half of the first and last label would lie beside the area, in a colour chosen for the area
      ...(s.kind === "area" && values.length > 1 ? { shiftX: { 0: AREA_EDGE_SHIFT, [values.length - 1]: -AREA_EDGE_SHIFT } } : {}),
      ...(onFill ? { color: hex(pieLabelInk(paint, theme)), pointColors: byPoint(points.map(([ci, c]) => [ci, hex(pieLabelInk(c, theme))])) } : {}),
      // a piece of 0 has no room for its "0"
      ...(onFill ? { format: `${labelFormat(decimals)};-${labelFormat(decimals)};;` } : {}),
    });
    return {
      kind: s.kind === "target" ? "bar" : s.kind,
      ...(isRight(x, si) ? { second: true } : {}),
      color: hex(paint),
      data: { name: s.name || `${s.kind} ${si + 1}`, labels, values }, // painter の凡例と同じ既定名
      format: {
        pointColors: byPoint(points.map(([ci, c]) => [ci, hex(c)])),
        ...(lay.polylines.some((p) => p.si === si && p.over) ? { edge: hex(pageColor(theme)) } : {}),
        labels: asideLabels(si, lay, placedLabels(x, si, lay, numbers, theme, label), theme),
      },
    };
  };

  const drawn = x.series.flatMap((s, si): Drawn[] => {
    if (s.kind === "target") {
      const mark = targetMark(x, si, lay, theme);
      return mark ? [mark] : [];
    }
    if (style === "range" && s.kind === "bar") return si === range[0]?.si ? rangeBars(x, lay, palette[si % palette.length], theme, label) : [];
    return [plain(s, si)];
  });

  const totals = stackTotals(x);
  if (totals.length) {
    const values = labels.map((_, ci) => totals.find((t) => t.ci === ci)?.value ?? 0);
    drawn.push({ kind: "bar", color: "FFFFFF", data: { name: "合計", labels, values }, format: { hidden: true, labels: label({ position: "inBase", bold: true }) } });
  }
  return {
    ...finish(drawn, options(x.series.length > 1 && (!lay.marks || lay.legend.length > 0))),
    ...firstOnTop,
    ...(style === "percent" && x.series.some((s) => s.kind === "area") ? { percentArea: true } : {}),
  };
}
