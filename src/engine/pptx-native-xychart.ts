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
import { SERIES_COLORS as XY_COLORS, waterfallColor } from "./diagram-xychart";
import { dimColor } from "./series-colors";
import { AXIS_PT, baseOptions, hex, type NativeChart, type NativeChartPart, type NativeChartSeries, type SeriesFormat, type SeriesLabels } from "./pptx-native-chart-base";
import { barSpans, barStyle, isDim, isHorizontal, labelDecimals, labelFormat, stackTotals, xychartRange, type WaterfallRole } from "./xychart-data";

/** 軸を持つ種（bar / line）の軸書式: 値軸の範囲・軸タイトル・目盛文字・破線グリッド（painter と同色）。 */
function axisOptions(spec: DiagramSpec, theme: ThemeConfig): PptxGenJS.IChartOpts {
  const x = spec.xychart!;
  const range = xychartRange(x); // #1057: the painter's range; when it reached below 0, its top and step too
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
    ...(x.ymax !== undefined || range.step ? { valAxisMaxVal: (x.ymax ?? range.ymax) / unit } : {}),
    ...(range.step ? { valAxisMajorUnit: range.step / unit } : {}),
    ...(unit > 1 ? { valAxisLabelFormatCode: "0%" } : {}),
    ...(range.ymin < 0 ? { catAxisLabelPos: "low" as const } : {}), // under the plot like the painter, not over the bars
    showCatAxisTitle: !!x.xlabel,
    ...(x.xlabel ? { catAxisTitle: x.xlabel, catAxisTitleColor: ink, catAxisTitleFontFace: font, catAxisTitleFontSize: AXIS_PT } : {}),
    showValAxisTitle: !!x.ylabel,
    ...(x.ylabel ? { valAxisTitle: x.ylabel, valAxisTitleColor: ink, valAxisTitleFontFace: font, valAxisTitleFontSize: AXIS_PT } : {}),
    valGridLine: { color: hex(theme.diagram_style.edge_color), style: "dash", size: 0.5 },
    catGridLine: { style: "none" },
  };
}

const BAR_OPTS: PptxGenJS.IChartOpts = { barDir: "col", barGrouping: "clustered", barGapWidthPct: 50 };
const LINE_OPTS: PptxGenJS.IChartOpts = { lineSize: 2, lineDataSymbol: "circle", lineDataSymbolSize: 7 };
const AREA_OPTS: PptxGenJS.IChartOpts = { lineSize: 0 };

const AREA_EDGE_SHIFT = 0.025;

interface Drawn { kind: "bar" | "line" | "area"; color: string; data: NativeChartSeries; format: SeriesFormat }

/** Drawing order of the chart types in one plot: areas at the back, lines in front. */
const ORDER = ["area", "bar", "line"] as const;

const present = (f: SeriesFormat) => Object.values(f).some((v) => v !== undefined);

/** The series in drawing order → one chart, or one part per type when they are mixed. */
function assemble(drawn: readonly Drawn[], options: PptxGenJS.IChartOpts, bar: PptxGenJS.IChartOpts, area: PptxGenJS.IChartOpts): NativeChart {
  const own = { bar, line: LINE_OPTS, area };
  const data = drawn.map((s) => s.data);
  const inOrder = ORDER.flatMap((k) => drawn.filter((s) => s.kind === k));
  const formats = Object.fromEntries(inOrder.flatMap((s, i) => (present(s.format) ? [[i, s.format]] : [])));
  const series = Object.keys(formats).length ? { series: formats } : {};
  const kinds = ORDER.filter((k) => drawn.some((s) => s.kind === k));
  if (kinds.length === 1) return { type: kinds[0], data, options: { ...options, ...own[kinds[0]], chartColors: drawn.map((s) => s.color) }, ...series };
  return {
    type: "combo",
    data,
    options,
    ...series,
    // One line part PER line series, its colour list filled with that one colour: in a multi-type chart
    // PptxGenJS strokes a line by its index WITHIN the part but fills its marker by its index across ALL
    // parts (and picks Math.random() when that overruns the list) — a uniform list makes both the same colour
    // and keeps the chart XML deterministic.
    parts: kinds.flatMap((k): NativeChartPart[] => {
      const of = drawn.filter((s) => s.kind === k);
      if (k === "line") return of.map((s) => ({ type: k, data: [s.data], options: { ...LINE_OPTS, chartColors: drawn.map(() => s.color) } }));
      return [{ type: k, data: of.map((s) => s.data), options: { ...own[k], chartColors: of.map((s) => s.color) } }];
    }),
  };
}

const byPoint = <T>(entries: [number, T][]): Record<number, T> | undefined => (entries.length ? Object.fromEntries(entries) : undefined);

/** Steps from total to total: a base without a fill, one series per kind of step (so each keeps its colour when the
 *  data is edited), and the values above. Below 0 a stacked base cannot hold them — null, drawn as shapes. */
function waterfall(x: XyChart, theme: ThemeConfig, palette: readonly string[], label: (o: Partial<SeriesLabels>) => SeriesLabels): Drawn[] | null {
  const spans = barSpans(x).slice(0, x.categories.length);
  if (spans.some((b) => b.from < 0 || b.to < 0)) return null;
  const labels = x.categories;
  const decimals = labelDecimals(x);
  const size = (b: (typeof spans)[number]) => +Math.abs(b.to - b.from).toPrecision(12);
  const bar = (name: string, values: number[], color: string, format: SeriesFormat): Drawn => ({ kind: "bar", color, data: { name, labels, values }, format });
  const step = (role: WaterfallRole, name: string): Drawn => {
    const color = waterfallColor(role, palette);
    const dims = spans.flatMap((b): [number, string][] => (b.role === role && b.dim ? [[b.ci, hex(dimColor(color, theme))]] : []));
    return bar(name, spans.map((b) => (b.role === role ? size(b) : 0)), hex(color), { pointColors: byPoint(dims) });
  };
  const signs = spans.flatMap((b): [number, string][] => (b.role === "total" ? [] : [[b.ci, labelFormat(decimals, b.role === "down" ? "-" : "+")]]));
  const values = label({ position: "inBase", pointFormats: byPoint(signs) });
  return [
    bar("土台", spans.map((b) => Math.min(b.from, b.to)), "FFFFFF", { hidden: true }),
    step("total", "合計"), step("up", "増加"), step("down", "減少"),
    ...(x.labels ? [bar("値", spans.map(size), "FFFFFF", { hidden: true, labels: values })] : []),
  ];
}

export function xyChart(spec: DiagramSpec, theme: ThemeConfig): NativeChart | null {
  const x = spec.xychart;
  if (!x || x.series.length === 0 || x.categories.length === 0) return null;
  const labels = x.categories;
  const palette = theme.figure?.series ?? XY_COLORS;
  const style = barStyle(x);
  const stacked = style === "stacked" || style === "percent";
  if (style === "percent" && x.series.some((s) => s.kind === "line")) return null; // a line has no place on a 0-1 axis
  const decimals = labelDecimals(x);
  const label = (o: Partial<SeriesLabels>): SeriesLabels => ({ format: labelFormat(decimals), color: hex(bareTextColor(theme)), font: theme.fonts.body, ...o });
  const sideways = isHorizontal(x);
  const bar: PptxGenJS.IChartOpts = {
    ...BAR_OPTS,
    ...(sideways ? { barDir: "bar" } : {}),
    ...(style === "percent" ? { barGrouping: "percentStacked" } : style !== "clustered" ? { barGrouping: "stacked" } : {}),
  };
  const area: PptxGenJS.IChartOpts = { ...AREA_OPTS, ...(stacked ? { barGrouping: "stacked" } : {}) };
  const options = (legend: boolean): PptxGenJS.IChartOpts => ({
    ...baseOptions(theme, spec.title, legend ? "b" : null),
    ...axisOptions(spec, theme),
  });

  const firstOnTop = sideways ? { firstOnTop: true } : {};
  if (style === "waterfall") {
    const drawn = waterfall(x, theme, palette, label);
    return drawn && { ...assemble(drawn, options(false), bar, area), ...firstOnTop };
  }

  const drawn = x.series.map((s, si): Drawn => {
    const values = s.values.slice(0, labels.length);
    const own = palette[si % palette.length];
    const paint = isDim(x, si) ? dimColor(own, theme) : own;
    const dims = s.kind === "bar" && !isDim(x, si)
      ? values.flatMap((_, ci): [number, string][] => (isDim(x, si, ci) ? [[ci, dimColor(own, theme)]] : [])) : [];
    const onFill = s.kind === "area" || (s.kind === "bar" && stacked);
    return {
      kind: s.kind,
      color: hex(paint),
      data: { name: s.name || `${s.kind} ${si + 1}`, labels, values }, // painter の凡例と同じ既定名
      format: {
        pointColors: byPoint(dims.map(([ci, c]) => [ci, hex(c)])),
        labels: !x.labels ? undefined : label({
          ...(s.kind === "line" ? { position: "t" as const } : s.kind === "bar" ? { position: stacked ? "ctr" as const : "outEnd" as const } : {}),
          // half of the first and last label would lie beside the area, in a colour chosen for the area
          ...(s.kind === "area" && values.length > 1 ? { shiftX: { 0: AREA_EDGE_SHIFT, [values.length - 1]: -AREA_EDGE_SHIFT } } : {}),
          ...(onFill ? { color: hex(pieLabelInk(paint, theme)), pointColors: byPoint(dims.map(([ci, c]) => [ci, hex(pieLabelInk(c, theme))])) } : {}),
          // a piece of 0 has no room for its "0"
          ...(onFill ? { format: `${labelFormat(decimals)};-${labelFormat(decimals)};;` } : {}),
        }),
      },
    };
  });
  const totals = stackTotals(x);
  if (totals.length) {
    const values = labels.map((_, ci) => totals.find((t) => t.ci === ci)?.value ?? 0);
    drawn.push({ kind: "bar", color: "FFFFFF", data: { name: "合計", labels, values }, format: { hidden: true, labels: label({ position: "inBase", bold: true }) } });
  }
  return {
    ...assemble(drawn, options(x.series.length > 1), bar, area),
    ...firstOnTop,
    ...(style === "percent" && x.series.some((s) => s.kind === "area") ? { percentArea: true } : {}),
  };
}
