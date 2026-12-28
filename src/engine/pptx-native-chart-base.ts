/**
 * pptx-native-chart-base.ts — the types and the text settings every native chart shares (#554), split from
 * pptx-native-chart so the bar / line / area mapping can have a file of its own (R1). Pure logic (R2).
 */
import type PptxGenJS from "pptxgenjs";
import type { Box } from "./draw-target";
import { type ThemeConfig, bareTextColor } from "./theme";
import type { XyMarks } from "./xychart-marks";

/** Text sizes of a native chart (pt), the painter's own: axis texts and legends, the values. They are the sizes before
 *  the fit; buildNativeChartParts multiplies every size of the chart by the scale the painter's text gets (#1097). */
export const AXIS_PT = 9;
export const VALUE_PT = 10;
/** A pie's legend is written as large as its percentages. */
export const PIE_LEGEND_PT = 10;

export type NativeChartKind = "pie" | "doughnut" | "bar" | "line" | "area" | "scatter" | "bubble" | "radar";

export interface NativeChartSeries {
  name: string;
  labels: string[];
  /** Scatter / bubble: null where the row belongs to another series. */
  values: (number | null)[];
  sizes?: (number | null)[];
}

export interface NativeChartPart {
  type: NativeChartKind;
  data: NativeChartSeries[];
  options: PptxGenJS.IChartOpts;
}

/**
 * `slide.addChart(type, data, options)` の入力（位置・サイズは含まない — nativeChartRect が与える）。
 * xychart で bar と line が混在する場合は `type: "combo"`: `parts` を PptxGenJS の複合 chart 配列として渡す
 * （`data` は painter と同じ系列順の全系列＝一致テスト用）。
 */
export interface NativeChart {
  type: NativeChartKind | "combo";
  data: NativeChartSeries[];
  options: PptxGenJS.IChartOpts;
  parts?: NativeChartPart[];
  /** pie: data-label colour per slice ("RRGGBB"). PptxGenJS takes one colour for all labels, so
   *  buildNativeChartParts writes these into the chart XML (#923). */
  pointLabelColors?: string[];
  /** pie: how far a slice's number is moved from the middle of the slice, by index, in shares of the chart's frame. */
  pointLabelMoves?: ({ x: number; y: number } | undefined)[];
  /** #1062: what PptxGenJS cannot say about one series, by its order in the chart (pptx-native-series writes it). */
  series?: Record<number, SeriesFormat>;
  /** Sideways bars: the first category on top, the value axis still at the bottom. */
  firstOnTop?: boolean;
  /** Areas as shares of 100 % (PptxGenJS writes this grouping for bars only). */
  percentArea?: boolean;
  /** #1126: series on PowerPoint's second pair of axes (pptx-native-second-axis). */
  secondAxis?: SecondAxis;
  edgeToEdge?: boolean;
  /** What PptxGenJS writes the same for both axes of a scatter chart: x, then y. */
  axisLooks?: readonly [AxisLook, AxisLook];
  /** #1097: the category names go on two lines, never at a slant: the lines of each, as the painter breaks them. */
  levelNames?: readonly (readonly string[])[];
  /** #1126: the category axis' title, at a place of the frame (shares). */
  categoryName?: AxisName;
  /** #1126: shapes inside the chart: what the painter draws beside the data (pptx-native-user-shapes). */
  drawing?: { frame: Box; marks: XyMarks; names: { text: string; box: Box; align: "left" | "right" }[]; theme: ThemeConfig };
  /** Text over the chart (a doughnut's centre); the box is in shares of the chart's frame. */
  overlay?: { box: Box; lines: { text: string; pt: number }[]; color: string; fonts: [first: string, rest: string] };
}

/** `low`: the numbers stand at the edge of the plot, not at the other axis' 0. */
export interface AxisLook { format: string; low: boolean }
export interface AxisName { text: string; x: number; y: number }
export interface SecondAxis {
  /** Index of each series in the chart. */
  series: number[];
  min: number; max: number;
  /** Absent: the axis is there but not drawn. */
  shown?: { step: number; format: string };
}

export type LabelPosition = "outEnd" | "inEnd" | "ctr" | "inBase" | "t" | "b" | "l" | "r";

/** Labels of one series: the values, linked to the cells so that they follow an edit of the data. */
export interface SeriesLabels {
  /** Number format, and the points that use another one (a waterfall's "+" and "-"). */
  format: string;
  pointFormats?: Record<number, string>;
  /** Absent for an area: the format allows no position there. */
  position?: LabelPosition;
  pointPositions?: Record<number, LabelPosition>;
  /** Fixed texts (a point's name). Given → only these points have a label. */
  pointTexts?: Record<number, string>;
  /** Only these points have a label. */
  only?: number[];
  color: string;
  pointColors?: Record<number, string>;
  /** Points whose label moves sideways, as a share of the chart's width. */
  shiftX?: Record<number, number>;
  shiftY?: Record<number, number>;
  /** #1126: the point whose label also says the series' name; `only` = the other points have none. */
  named?: { point: number; only: boolean; bold: boolean };
  bold?: boolean;
  /** Points whose label has a ground of its own: a line's value over a bar. */
  plates?: { color: string; points: number[] };
  font: string;
}
export interface SeriesFormat {
  /** Drawn without a fill and left out of the legend: it only holds other bars or labels in place. */
  hidden?: boolean;
  /** Fill of single points ("RRGGBB"). */
  pointColors?: Record<number, string>;
  /** #1126: bars without a fill of which only the end shows, as a mark `size` thick (on the value axis), `back` towards
   *  smaller values, and `widthPt` long across it, whatever size the reader gives the chart. */
  mark?: { size: number; back: boolean; widthPt: number };
  labels?: SeriesLabels;
  /** A line that runs over bars: an edge in this colour (the page's). */
  edge?: string;
}

export const hex = (c: string) => c.replace(/^#/, "");

/** 全種共通の文字書式（painter と同じ: 本文フォント・素地上の文字色）とタイトル・凡例。 */
export function baseOptions(theme: ThemeConfig, title: string | undefined, legend: "r" | "b" | null, legendPt = AXIS_PT): PptxGenJS.IChartOpts {
  const ink = hex(bareTextColor(theme));
  const font = theme.fonts.body;
  return {
    showTitle: !!title,
    ...(title ? { title, titleFontFace: theme.fonts.heading, titleFontSize: 13, titleColor: ink } : {}),
    showLegend: legend !== null,
    ...(legend ? { legendPos: legend, legendFontFace: font, legendFontSize: legendPt, legendColor: ink } : {}),
  };
}
