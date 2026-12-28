/**
 * pptx-native-chart-base.ts — the types and the text settings every native chart shares (#554), split from
 * pptx-native-chart so the bar / line / area mapping can have a file of its own (R1). Pure logic (R2).
 */
import type PptxGenJS from "pptxgenjs";
import { type ThemeConfig, bareTextColor } from "./theme";

/** Legend font size (pt) — the same for the native legend (baseOptions) and its width estimate in pptx-native-chart. */
export const LEGEND_PT = 10;

export type NativeChartKind = "pie" | "bar" | "line" | "area" | "radar";

export interface NativeChartSeries {
  name: string;
  labels: string[];
  values: number[];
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
  /** #1062: what PptxGenJS cannot say about one series, by its order in the chart (pptx-native-series writes it). */
  series?: Record<number, SeriesFormat>;
  /** Sideways bars: the first category on top, the value axis still at the bottom. */
  firstOnTop?: boolean;
  /** Areas as shares of 100 % (PptxGenJS writes this grouping for bars only). */
  percentArea?: boolean;
}

/** Value labels of one series: linked to the cells, so they follow an edit of the data. */
export interface SeriesLabels {
  /** Number format, and the points that use another one (a waterfall's "+" and "-"). */
  format: string;
  pointFormats?: Record<number, string>;
  /** Absent for an area: the format allows no position there. */
  position?: "outEnd" | "ctr" | "inBase" | "t";
  color: string;
  pointColors?: Record<number, string>;
  /** Points whose label moves sideways, as a share of the chart's width. */
  shiftX?: Record<number, number>;
  bold?: boolean;
  font: string;
}
export interface SeriesFormat {
  /** Drawn without a fill and left out of the legend: it only holds other bars or labels in place. */
  hidden?: boolean;
  /** Fill of single points ("RRGGBB"). */
  pointColors?: Record<number, string>;
  labels?: SeriesLabels;
}

export const hex = (c: string) => c.replace(/^#/, "");

/** 全種共通の文字書式（painter と同じ: 本文フォント・素地上の文字色）とタイトル・凡例。 */
export function baseOptions(theme: ThemeConfig, title: string | undefined, legend: "r" | "b" | null): PptxGenJS.IChartOpts {
  const ink = hex(bareTextColor(theme));
  const font = theme.fonts.body;
  return {
    showTitle: !!title,
    ...(title ? { title, titleFontFace: theme.fonts.heading, titleFontSize: 13, titleColor: ink } : {}),
    showLegend: legend !== null,
    ...(legend ? { legendPos: legend, legendFontFace: font, legendFontSize: LEGEND_PT, legendColor: ink } : {}),
  };
}
