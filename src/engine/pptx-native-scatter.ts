/**
 * pptx-native-scatter.ts — #1062: DiagramSpec(scatter) → a native PowerPoint scatter / bubble chart. The ranges,
 * the marks' colours and the side each name is written on come from the painter's layout (R8). Pure logic (R2).
 */
import type PptxGenJS from "pptxgenjs";
import type { DiagramSpec } from "./schema";
import type { Box } from "./draw-target";
import { type ThemeConfig, bareTextColor } from "./theme";
import { computeScatterLayout } from "./diagram-scatter";
import { dimColor } from "./series-colors";
import { AXIS_PT, baseOptions, hex, type LabelPosition, type NativeChart, type SeriesFormat } from "./pptx-native-chart-base";
import { axisFormat, withMinus } from "./xychart-data";
import { allPoints, asValueRange, isBubble, scatterRanges, xAxisName, type AxisRange } from "./scatter-data";

const EMBED_TOP = 0.8; // paintDiagram's start line for an embedded figure (omitTitle)
const MARKER_PT = 9; // the painter's dot

function axes(spec: DiagramSpec, theme: ThemeConfig): PptxGenJS.IChartOpts {
  const s = spec.scatter!;
  const { x, y } = scatterRanges(s);
  const ink = hex(bareTextColor(theme));
  const font = theme.fonts.body;
  const grid = { color: hex(theme.diagram_style.edge_color), style: "dash" as const, size: 0.5 };
  const xName = xAxisName(s);
  const low = (r: AxisRange) => (r.min < 0 ? { pos: "low" as const } : { pos: "nextTo" as const });
  return {
    catAxisMinVal: x.min, catAxisMaxVal: x.max, catAxisMajorUnit: x.step, catAxisLabelPos: low(y).pos,
    valAxisMinVal: y.min, valAxisMaxVal: y.max, valAxisMajorUnit: y.step, valAxisLabelPos: low(x).pos,
    catAxisLabelColor: ink, catAxisLabelFontFace: font, catAxisLabelFontSize: AXIS_PT,
    valAxisLabelColor: ink, valAxisLabelFontFace: font, valAxisLabelFontSize: AXIS_PT,
    showCatAxisTitle: !!xName,
    ...(xName ? { catAxisTitle: xName, catAxisTitleColor: ink, catAxisTitleFontFace: font, catAxisTitleFontSize: AXIS_PT } : {}),
    showValAxisTitle: !!s.ylabel,
    ...(s.ylabel ? { valAxisTitle: s.ylabel, valAxisTitleColor: ink, valAxisTitleFontFace: font, valAxisTitleFontSize: AXIS_PT } : {}),
    catGridLine: grid, valGridLine: grid,
  };
}

/** PptxGenJS has one number format for both axes. */
const formatOf = (r: AxisRange) => withMinus(axisFormat(asValueRange(r)));

export function scatterChart(spec: DiagramSpec, theme: ThemeConfig, region?: Box): NativeChart | null {
  const s = spec.scatter;
  const points = s ? allPoints(s) : [];
  if (!s || points.length === 0) return null;
  const ranges = scatterRanges(s);
  const { marks } = computeScatterLayout(spec, EMBED_TOP, region, theme.figure?.series, theme.figure?.accents);
  const bubble = isBubble(s);
  const drawn = s.series.map((r, si) => ({ r, si })).filter(({ r }) => r.points.length > 0);
  // one row per point: the x column is shared, a series is blank in the rows of the others
  const own = <T,>(si: number, get: (p: (typeof points)[number]) => T) => points.map((p) => (p.si === si ? get(p) : null));
  const series = Object.fromEntries(drawn.flatMap(({ si }, i): [number, SeriesFormat][] => {
    const rows = marks.flatMap((m, row) => (m.si === si ? [{ m, row }] : []));
    const named = rows.filter(({ m }) => m.label);
    const dims = rows.filter(({ m }) => m.dim).map(({ m, row }): [number, string] => [row, hex(dimColor(m.color, theme))]);
    if (named.length === 0 && dims.length === 0) return [];
    return [[i, {
      ...(dims.length ? { pointColors: Object.fromEntries(dims) } : {}),
      ...(named.length ? {
        labels: {
          format: "General", color: hex(bareTextColor(theme)), font: theme.fonts.body, position: "r" as const,
          pointTexts: Object.fromEntries(named.map(({ m, row }) => [row, m.label!.text])),
          pointPositions: Object.fromEntries(named.map(({ m, row }): [number, LabelPosition] => [row, m.label!.side])),
        },
      } : {}),
    }]];
  }));
  return {
    type: bubble ? "bubble" : "scatter",
    data: [
      { name: s.xlabel || "X", labels: [], values: points.map((p) => p.x) },
      ...drawn.map(({ r, si }) => ({
        name: r.name || `系列 ${si + 1}`, labels: [], values: own(si, (p) => p.y), ...(bubble ? { sizes: own(si, (p) => p.size ?? 0) } : {}),
      })),
    ],
    options: {
      ...baseOptions(theme, spec.title, s.series.length > 1 ? "b" : null),
      ...axes(spec, theme),
      chartColors: drawn.map(({ si }) => hex(marks.find((m) => m.si === si)!.color)),
      ...(bubble ? {} : { lineSize: 0, lineDataSymbol: "circle" as const, lineDataSymbolSize: MARKER_PT }),
    },
    ...(Object.keys(series).length ? { series } : {}),
    axisFormats: [formatOf(ranges.x), formatOf(ranges.y)],
  };
}
