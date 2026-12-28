/**
 * schema-charts.ts — Data-visualisation sub-object schemas for DiagramSpec
 * (quadrant / gantt / xychart / scatter / radar / kpi, and the pie settings). Each is a standalone z.object with
 * no node/edge dependency, so this file only needs zod — no import cycle with
 * schema.ts, which imports these for DiagramSpecSchema and re-exports them
 * (`export *`) so `from "./schema"` keeps resolving them. Split out for R1.
 * Pure logic (R2): no DOM / Tauri.
 */

import { z } from "zod/v4";

/** A colour for a series, category or slice by name: accent1 to accent6 of the template, or "#RRGGBB". */
const NamedColors = z.array(z.object({ name: z.string(), color: z.string() }));

// Quadrant chart (2x2 matrix): axis labels, 4 quadrant labels, plotted points.
// q1=top-right, q2=top-left, q3=bottom-left, q4=bottom-right; point x/y in [0,1].
export const QuadrantSchema = z.object({
  xLow: z.string().default(""),
  xHigh: z.string().default(""),
  yLow: z.string().default(""),
  yHigh: z.string().default(""),
  q1: z.string().default(""),
  q2: z.string().default(""),
  q3: z.string().default(""),
  q4: z.string().default(""),
  /** `size`: the AREA of the point's circle. One size written makes the figure as wide as its frame. */
  points: z.array(z.object({ label: z.string(), x: z.number(), y: z.number(), size: z.number().optional() })).default([]),
  /** What the size of a circle means. */
  sizeLabel: z.string().optional(),
  /** Quadrant or point names kept in colour; the quadrants are filled lightly, the other points fade. */
  highlight: z.array(z.string()).optional(),
  /** By point or quadrant name. A colour written stays as it is outside the highlight too. */
  colors: NamedColors.optional(),
});
export type Quadrant = z.infer<typeof QuadrantSchema>;

// Gantt chart: tasks with start/end as DAY OFFSETS from `startDate` (the parser
// resolves dates/durations/`after` deps into offsets); status ∈ done/active/crit/milestone.
export const GanttSchema = z.object({
  startDate: z.string().default(""),
  tasks: z.array(z.object({
    name: z.string(),
    section: z.string().default(""),
    start: z.number(),
    end: z.number(),
    status: z.string().default(""),
  })).default([]),
  /** #1215: "roadmap" = names inside the bars, tasks that do not overlap on one row, sections as row heads, years and
   *  their parts as the heading. Left out, one row per task with its name on the left. */
  style: z.enum(["roadmap"]).optional(),
  /** Roadmap: the month a year starts with (4 = fiscal years from April, written 年度). */
  yearStart: z.number().int().min(1).max(12).optional(),
  /** Roadmap: the bars' colours, by task, section or phase name. */
  colors: NamedColors.optional(),
  /** Roadmap: a band of phases under the years, from day `start` to day `end`. */
  phases: z.array(z.object({ name: z.string(), note: z.string().default(""), start: z.number(), end: z.number() })).optional(),
});
export type Gantt = z.infer<typeof GanttSchema>;

// XY chart (Mermaid xychart-beta): categorical x-axis + one or more numeric
// series, each drawn as bars, a line or an area. ymax auto-computed when omitted.
// #1062: the optional settings are left undefined when not written, so an older chart parses and prints as it did.
export const XyChartSchema = z.object({
  xlabel: z.string().default(""),
  ylabel: z.string().default(""),
  ymin: z.number().default(0),
  ymax: z.number().optional(),
  /** How several series share a category: side by side (default), piled up, as shares of 100 %, or — one series — as
   *  steps from one total to the next. "range" (#1126) draws bars from the first bar series (low) to the second (high). */
  style: z.enum(["clustered", "stacked", "percent", "waterfall", "range"]).optional(),
  /** Bars run sideways, the first category on top. */
  horizontal: z.boolean().optional(),
  /** Write each value at its bar / point, and the sum on each stacked bar. */
  labels: z.boolean().optional(),
  /** Waterfall: the categories whose bar is a total standing on 0. */
  totals: z.array(z.string()).optional(),
  /** Category or series names kept in colour; the rest fades. */
  highlight: z.array(z.string()).optional(),
  // #1126: the right axis (read by the line series with `axis: right`): its name and range.
  ylabel2: z.string().optional(),
  ymin2: z.number().optional(),
  ymax2: z.number().optional(),
  /** "end": each line's name and last value stand at its end instead of in the legend. */
  legend: z.enum(["bottom", "end"]).optional(),
  /** Straight lines across the plot at one value (a target, an average). */
  lines: z.array(z.object({ value: z.number(), label: z.string().default("") })).optional(),
  /** An arrow from one category to another (first and last when omitted); without a label it says the change in %. */
  growth: z.object({ from: z.string().optional(), to: z.string().optional(), series: z.string().optional(), label: z.string().optional() }).optional(),
  /** Short texts pointing at the value of a category (of the first series unless `series` names one). */
  notes: z.array(z.object({ at: z.string(), series: z.string().optional(), text: z.string() })).optional(),
  /** Figures or words in line with the bars, one text per category: columns right of sideways bars, else rows below. */
  table: z.array(z.object({ name: z.string().default(""), values: z.array(z.string()).default([]) })).optional(),
  /** A bracket over the bars from one category to another, with a few words. */
  groups: z.array(z.object({ from: z.string(), to: z.string(), label: z.string().default("") })).optional(),
  colors: NamedColors.optional(),
  categories: z.array(z.string()).default([]),
  series: z.array(z.object({
    /** "target" (#1126): a mark across the bar of each category. */
    kind: z.enum(["bar", "line", "area", "target"]),
    name: z.string().default(""),
    /** A line read on the right axis. */
    axis: z.enum(["left", "right"]).optional(),
    values: z.array(z.number()).default([]),
  })).default([]),
});
export type XyChart = z.infer<typeof XyChartSchema>;

/** #1062: settings of a pie (its slices stay the nodes). All optional, so an older pie prints as it did. */
export const PieSettingsSchema = z.object({
  style: z.enum(["pie", "doughnut"]).optional(),
  /** Doughnut: text in the hole; a line break starts a smaller second line. */
  center: z.string().optional(),
  /** Slice names kept in colour; the rest fades. */
  highlight: z.array(z.string()).optional(),
  colors: NamedColors.optional(),
});
export type PieSettings = z.infer<typeof PieSettingsSchema>;

// #1062 scatter chart: points on two number axes; a point with a `size` makes it a bubble chart (size = area).
export const ScatterSchema = z.object({
  xlabel: z.string().default(""),
  ylabel: z.string().default(""),
  /** What the bubble size means; written with the x axis name. */
  sizeLabel: z.string().optional(),
  xmin: z.number().optional(),
  xmax: z.number().optional(),
  ymin: z.number().optional(),
  ymax: z.number().optional(),
  /** Point or series names kept in colour; the rest fades. */
  highlight: z.array(z.string()).optional(),
  colors: NamedColors.optional(),
  series: z.array(z.object({
    name: z.string().default(""),
    points: z.array(z.object({ label: z.string().default(""), x: z.number(), y: z.number(), size: z.number().optional() })).default([]),
  })).default([]),
});
export type Scatter = z.infer<typeof ScatterSchema>;

// Radar / spider chart: N axes, each series gives one value per axis (0..max).
export const RadarSchema = z.object({
  axes: z.array(z.string()).default([]),
  max: z.number().default(5),
  series: z.array(z.object({
    name: z.string().default(""),
    values: z.array(z.number()).default([]),
  })).default([]),
});
export type Radar = z.infer<typeof RadarSchema>;

// KPI cards: big-number stat tiles. `value`/`delta` are strings (units allowed);
// `trend` ∈ up/down/"" tints the delta.
export const KpiSchema = z.object({
  cards: z.array(z.object({
    value: z.string(),
    label: z.string().default(""),
    delta: z.string().default(""),
    trend: z.string().default(""),
  })).default([]),
});
export type Kpi = z.infer<typeof KpiSchema>;
