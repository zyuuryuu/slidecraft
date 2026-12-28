/**
 * xychart-data.ts — #1062: what a bar / line / area chart draws, before any position: each bar's span on the value
 * axis (side by side, stacked, 100 %, waterfall), the stacked areas, the totals, the axis range and the label text.
 *
 * The painter (diagram-xychart), the native chart (pptx-native-xychart) and the diagnostics (chart-axis-check) all
 * read these functions, so the three cannot disagree on an amount (R8). A chart with none of the #1062 settings
 * gives the spans and the range it always had. Pure logic (R2).
 */
import type { XyChart } from "./schema-charts";

export type BarStyle = "clustered" | "stacked" | "percent" | "waterfall" | "range";
export type WaterfallRole = "up" | "down" | "total";

/** One bar piece: series `si`, category `ci`, drawn from `from` to `to` on the value axis. */
export interface BarSpan {
  si: number; ci: number;
  /** Position among the bars side by side in the category, and how many there are. */
  slot: number; slots: number;
  from: number; to: number;
  /** The amount as written (a 100 % bar's span is its share, its value is not). */
  value: number;
  role?: WaterfallRole;
  /** Not one of the highlighted categories / series. */
  dim?: boolean;
}
export interface AreaBand { si: number; lower: number[]; upper: number[] }

/** Lines and areas have no waterfall form, so that style needs a bar series first; a range needs its low and high. */
export function barStyle(x: XyChart): BarStyle {
  const s = x.style ?? "clustered";
  if (s === "range") return x.series.filter((o) => o.kind === "bar").length === 2 ? s : "clustered";
  return s === "waterfall" && x.series[0]?.kind !== "bar" ? "clustered" : s;
}

/** One bar per category at most, so that a colour given to a category is its bar's. */
export const oneBarEach = (x: XyChart): boolean =>
  ["waterfall", "range"].includes(barStyle(x)) || x.series.filter((s) => s.kind === "bar").length === 1;

/** Lines and areas cannot run sideways (PowerPoint has no such chart). */
export const isHorizontal = (x: XyChart): boolean => !!x.horizontal && x.series.every((s) => s.kind === "bar" || s.kind === "target");

/** #1090: the chart without the values that have no item (a miscounted list): they have no place on the plot. A chart
 *  without any item names keeps them. chart-data-check says so to the author. */
export function withinCategories(x: XyChart): XyChart {
  const n = x.categories.length;
  if (n === 0 || x.series.every((s) => s.values.length <= n)) return x;
  return { ...x, series: x.series.map((s) => ({ ...s, values: s.values.slice(0, n) })) };
}

/** The series that are drawn: a waterfall is one run of amounts. */
export const drawnSeries = (x: XyChart): XyChart["series"] => (barStyle(x) === "waterfall" ? x.series.slice(0, 1) : x.series);

/** #1126: whether series `si` is a line read on the right axis. The left axis always keeps a series. */
export function isRight(x: XyChart, si: number): boolean {
  const right = (s: XyChart["series"][number]) => s.kind === "line" && s.axis === "right";
  return !!x.series[si] && right(x.series[si]) && !isHorizontal(x) && !["percent", "waterfall"].includes(barStyle(x)) && !x.series.every(right);
}

/** Whether series `si` (and category `ci`, for a bar) is out of the highlight. */
export function isDim(x: XyChart, si: number, ci?: number): boolean {
  const names = x.highlight;
  if (!names?.length) return false;
  const series = x.series.some((s) => s.name && names.includes(s.name));
  const cats = x.categories.some((c) => names.includes(c));
  const outOfSeries = series && !names.includes(x.series[si]?.name || "");
  const outOfCats = cats && ci !== undefined && !names.includes(x.categories[ci]);
  return outOfSeries || outOfCats;
}

const sum = (v: readonly number[]) => v.reduce((a, b) => a + b, 0);
const clean = (v: number) => +v.toPrecision(12); // 0.1 + 0.2 → 0.3

function stackSpans(rows: readonly { si: number; values: readonly number[] }[], percent: boolean): Omit<BarSpan, "slot" | "slots">[] {
  const n = Math.max(0, ...rows.map((r) => r.values.length));
  return Array.from({ length: n }, (_, ci) => {
    const all = sum(rows.map((r) => Math.abs(r.values[ci] ?? 0)));
    const k = percent ? (all > 0 ? 100 / all : 0) : 1;
    let up = 0;
    let down = 0;
    return rows.filter((r) => ci < r.values.length).map(({ si, values }) => {
      const value = values[ci];
      const from = value < 0 ? down : up;
      const to = clean(from + value * k);
      if (value < 0) down = to;
      else up = to;
      return { si, ci, from, to, value };
    });
  }).flat();
}

function waterfallSpans(x: XyChart): BarSpan[] {
  let level = 0;
  return x.series[0].values.map((value, ci) => {
    const total = !!x.totals?.includes(x.categories[ci]);
    const from = total ? 0 : level;
    const to = total ? value : clean(level + value);
    level = to;
    return { si: 0, ci, slot: 0, slots: 1, from, to, value, role: total ? "total" : value < 0 ? "down" : "up", dim: isDim(x, 0, ci) };
  });
}

/** Every bar, series by series. */
export function barSpans(x: XyChart): BarSpan[] {
  const style = barStyle(x);
  if (style === "waterfall") return waterfallSpans(x);
  const rows = x.series.flatMap((s, si) => (s.kind === "bar" ? [{ si, values: s.values }] : []));
  const dim = (si: number, ci: number) => isDim(x, si, ci);
  if (style === "range") {
    const [a, b] = rows;
    return a.values.slice(0, b.values.length).map((v, ci) =>
      ({ si: a.si, ci, slot: 0, slots: 1, from: Math.min(v, b.values[ci]), to: Math.max(v, b.values[ci]), value: b.values[ci], dim: dim(a.si, ci) }));
  }
  if (style === "clustered") {
    return rows.flatMap(({ si, values }, slot) =>
      values.map((value, ci) => ({ si, ci, slot, slots: rows.length, from: 0, to: value, value, dim: dim(si, ci) })));
  }
  return stackSpans(rows, style === "percent").map((b) => ({ ...b, slot: 0, slots: 1, dim: dim(b.si, b.ci) })).sort((a, b) => a.si - b.si);
}

/** Whether a bar of this value is a bare 0 on the axis: nothing to see, unless the 0 is written. */
export const isZeroBar = (x: XyChart | undefined, value: number): boolean => !!x && value === 0 && barStyle(x) === "clustered" && !((x.ymin ?? 0) > 0);

/** Every area: from 0, or on top of the area before it when stacked. */
export function areaBands(x: XyChart): AreaBand[] {
  const rows = x.series.flatMap((s, si) => (s.kind === "area" ? [{ si, values: s.values }] : []));
  const style = barStyle(x);
  if (style === "clustered") return rows.map(({ si, values }) => ({ si, lower: values.map(() => 0), upper: [...values] }));
  const spans = stackSpans(rows, style === "percent");
  return rows.map(({ si }) => {
    const own = spans.filter((b) => b.si === si);
    return { si, lower: own.map((b) => b.from), upper: own.map((b) => b.to) };
  });
}

/** The sum over each stacked bar and where it is written (the end of the pile above 0). Empty when not shown. */
export function stackTotals(x: XyChart): { ci: number; at: number; value: number }[] {
  if (!x.labels || barStyle(x) !== "stacked") return [];
  const spans = barSpans(x);
  const cats = [...new Set(spans.map((b) => b.ci))].sort((a, b) => a - b);
  return cats.flatMap((ci) => {
    const own = spans.filter((b) => b.ci === ci);
    return own.length > 1 ? [{ ci, at: Math.max(0, ...own.map((b) => b.to)), value: clean(sum(own.map((b) => b.value))) }] : [];
  });
}

export function niceCeil(v: number): number {
  if (v <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / mag;
  const nice = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return nice * mag;
}

/** Where each value ends on the value axis, series by series (a stacked piece ends on top of the ones below it). */
export function reachedValues(x: XyChart): { si: number; ci: number; at: number }[] {
  const at = new Map<number, number[]>();
  if (barStyle(x) !== "range") for (const b of barSpans(x)) at.set(b.si, [...(at.get(b.si) ?? []), b.to]);
  for (const a of areaBands(x)) at.set(a.si, a.upper);
  return drawnSeries(x).flatMap((s, si) => (at.get(si) ?? s.values).map((v, ci) => ({ si, ci, at: v })));
}

/** #1062: these charts get whole steps on the axis and a little room for the label over the tallest bar. */
const hasOwnAxis = (x: XyChart) => barStyle(x) !== "clustered" || !!x.labels || isHorizontal(x) || x.series.some((s) => s.kind === "area") || hasExtras(x);

/** #1126: a setting that puts something beside the bars and lines. These charts have a fixed plot area and axis, so
 *  that the native chart and the shapes over it stay where the painter has them. */
export const hasExtras = (x: XyChart): boolean =>
  !!(x.lines?.length || x.growth || x.table?.length || x.groups?.length || x.notes?.length || x.legend === "end") || barStyle(x) === "range" || x.series.some((s, i) => s.kind === "target" || isRight(x, i));

/** #1126: lines with their names at the end run from edge to edge of the plot (PowerPoint: axis position "on tick
 *  marks"), so that the names stand right beside them. With written values they keep their distance: those of the
 *  first points would lie on the axis. */
export const edgeToEdge = (x: XyChart): boolean => !x.labels && x.legend === "end" && x.categories.length > 1 && x.series.every((s) => s.kind === "line");

/** Bars below, lines of the right axis above: the share of the height the bars take, and where the lines start. */
const BARS_TO = 0.58;
const LINES_FROM = 0.7;
const twoBands = (x: XyChart, vals: readonly number[]) =>
  x.series.some((_, i) => isRight(x, i)) && x.series.some((s) => s.kind === "bar") && !x.ymin && [x.ymax, x.ymin2, x.ymax2].every((v) => v === undefined)
  && vals.every((v) => v >= 0) && x.series.every((s, i) => !isRight(x, i) || s.values.every((v) => v >= 0));

/** An axis range; ticks are written only up to `shownTo` / from `shownFrom`. */
export interface ValueRange { ymin: number; ymax: number; step?: number; shownTo?: number; shownFrom?: number }

/** The columns (rows of an upright chart) with something in them, cut to the categories. */
export function tableOf(x: XyChart | undefined): { name: string; values: string[] }[] {
  const n = x?.categories.length ?? 0;
  return (x?.table ?? []).filter((t) => n > 0 && t.values.slice(0, n).some((v) => v.trim())).map((t) => ({ name: t.name, values: Array.from({ length: n }, (_, i) => t.values[i] ?? "") }));
}

/** With the values written at the bars and more figures in line with them, the axis' numbers say nothing new. */
export const hidesAxis = (x: XyChart | undefined): boolean => !!x?.labels && tableOf(x).length > 0 && !x.series.some((_, i) => isRight(x, i));

/** Share of the axis that the number under a bar or a point takes. */
const UNDER_BAR = 0.09;

/** #1057: the value-axis range. `ymin: 0` is also what an omitted ymin parses to, so 0 with negative data means
 *  "not chosen": the axis then reaches below the lowest value, on a step that puts a tick on 0 (`step` is set only
 *  then, and for the #1062 charts). The painter, the native chart and the diagnostics all read this one function (R8). */
export const xychartRange = (x: XyChart | undefined): ValueRange => (x && sharedZero(x)?.left) ?? leftRange(x);

function leftRange(x: XyChart | undefined): ValueRange {
  const vals = x ? [...reachedValues(x).filter((r) => !isRight(x, r.si)).map((r) => r.at), ...(x.lines ?? []).map((l) => l.value)] : [];
  if (x && barStyle(x) === "range" && !x.ymin && x.ymax === undefined && Math.min(...vals) > 0) {
    const [lo, hi] = [Math.min(...vals), Math.max(...vals)];
    const step = niceCeil((hi - lo || hi) / 5);
    return { ymin: clean(Math.floor(lo / step) * step), ymax: clean(Math.ceil(hi / step) * step), step };
  }
  const lowest = Math.min(0, ...vals);
  const own = !!x && hasOwnAxis(x);
  if (own || ((x?.ymin ?? 0) === 0 && lowest < 0)) {
    const room = own && x.labels && barStyle(x) !== "percent" && !hasExtras(x) ? 1.05 : 1; // the extras keep a row for it
    const highest = x?.ymax ?? Math.max(0, ...vals) * room;
    const chosen = x?.ymin ? x.ymin : undefined;
    const step = niceCeil((Math.max(0, highest) - (chosen ?? lowest * room)) / 5);
    const up = (v: number) => +(Math.ceil(v / step - 1e-9) * step).toPrecision(12); // whole steps, float noise removed
    // the number of a bar that hangs down stands under it, above the category names
    const under = x?.labels && barStyle(x) === "clustered" && barSpans(x).some((b) => b.to === lowest) ? UNDER_BAR * (Math.max(0, highest) - lowest) : 0;
    const ymin = chosen ?? (lowest < 0 ? -up(-lowest * room + under) : 0);
    const ymax = x?.ymax ?? (chosen === undefined ? up(highest) : clean(ymin + up(highest - ymin)));
    // no number is written on the axis, so it need not end on a whole step: the bars take the height
    if (hidesAxis(x) && x?.ymax === undefined && highest > ymin) return { ymin, ymax: highest, step };
    if (x && twoBands(x, vals) && highest > 0) return { ymin, ymax: +(highest / BARS_TO).toPrecision(4), step, shownTo: ymax };
    return { ymin, ymax: ymax <= ymin ? ymin + step : ymax, step };
  }
  const ymin = x?.ymin ?? 0;
  const ymax = x?.ymax ?? niceCeil(Math.max(1, ...vals));
  return { ymin, ymax: ymax <= ymin ? ymin + 1 : ymax };
}

/** Tick labels closer than this (layout inches) read as one block; a step taken for that leaves them this far apart. */
const TICKS_CLOSE = 0.16;
const TICKS_APART = 0.2;

/** The range on a plot of height `plotH`: a low one gets a wider step, with whole steps up to the top. */
export function rangeOnPlot(x: XyChart | undefined, plotH: number): ValueRange {
  const r = xychartRange(x);
  const gap = (step: number, top = r.ymax, low = r.ymin) => (plotH * step) / (top - low);
  let step = r.step ?? niceCeil((r.ymax - r.ymin) / 5);
  if (!x || hasExtras(x) || isHorizontal(x) || gap(step) >= TICKS_CLOSE) return r;
  const top = () => x.ymax ?? clean((x.ymin && x.ymin > 0 ? x.ymin : 0) + Math.ceil((r.ymax - (x.ymin && x.ymin > 0 ? x.ymin : 0)) / step - 1e-9) * step);
  const low = () => (r.ymin < 0 && !x.ymin ? clean(Math.floor(r.ymin / step + 1e-9) * step) : r.ymin);
  while (step < r.ymax - r.ymin && gap(step, top(), low()) < TICKS_APART) step = niceCeil(step * 1.01);
  return { ymin: low(), ymax: top(), step };
}

/** Two axes with values below 0 on either: 0 stands at one height, or a value above 0 of the one would lie under the
 *  0 line of the other and read as below it. Both get the same number of steps below 0 and above it. Undefined where no
 *  value is below 0, or the author gave an end of an axis. */
function sharedZero(x: XyChart): { left: ValueRange & { step: number }; right: ValueRange & { step: number } } | undefined {
  const vals = x.series.flatMap((s, i) => (isRight(x, i) ? s.values : []));
  if (!vals.length || x.ymin || [x.ymax, x.ymin2, x.ymax2].some((v) => v !== undefined)) return undefined;
  const own = leftRange(x);
  const [low, hi] = [Math.min(0, ...vals), Math.max(0, ...vals)];
  if (!own.step || (own.ymin >= 0 && low >= 0)) return undefined;
  const lo = x.labels && low < 0 ? low - UNDER_BAR * (hi - low) : low; // the number of the lowest point stands under it
  const least = Math.round(-own.ymin / own.step), above = Math.max(1, Math.round(own.ymax / own.step));
  // more steps below 0 make the bars lower and the line's steps finer: the best is where both use most of the height
  const tries = Array.from({ length: above + 1 }, (_, k) => {
    const below = least + k;
    let step = niceCeil((hi - lo || 1) / (above + below));
    while (step * below < -lo - 1e-9 * step || step * above < hi - 1e-9 * step) step = niceCeil(step * 1.01);
    return { below, step, used: ((least + above) / (below + above)) * ((hi - lo) / (step * (below + above))) };
  }).filter((t) => t.below > 0);
  const best = tries.reduce((a, b) => (b.used > a.used + 1e-9 ? b : a));
  const axis = (step: number) => ({ ymin: clean(-best.below * step), ymax: clean(above * step), step });
  return { left: axis(own.step), right: axis(best.step) };
}

/** #1126: the right axis; undefined when no series is read on it. Over bars its lines keep to the top of the plot, so
 *  neither they nor their values run into the bars; its ticks then start at the lines. */
export function rightRange(x: XyChart): (ValueRange & { step: number }) | undefined {
  const vals = x.series.flatMap((s, i) => (isRight(x, i) ? s.values : []));
  if (!vals.length) return undefined;
  const shared = sharedZero(x);
  if (shared) return shared.right;
  const left = leftRange(x);
  const [lo, hi] = [Math.min(...vals), Math.max(...vals)];
  if (left.shownTo !== undefined) {
    // PowerPoint writes the sign of a number below 0 even where its format is empty, unless the format has a part of
    // its own for such numbers, and then no condition can hide the ones above 0. So the ticks to hide are never both:
    // all above 0, or none but 0 above it (a wider step gets there).
    for (let step = niceCeil((hi - lo || Math.abs(hi) || 1) / 3); ; step = niceCeil(step * 1.01)) {
      const from = Math.floor(lo / step + 1e-9) * step;
      const ymax = clean(Math.max(Math.ceil(hi / step - 1e-9) * step, from + step));
      const ymin = clean(Math.floor((ymax - (ymax - from) / (1 - LINES_FROM)) / step + 1e-9) * step);
      if (ymin >= 0 || from <= step * 1.001) return { ymin, ymax, step, shownFrom: clean(from) };
    }
  }
  const ymin = x.ymin2 ?? Math.min(0, lo);
  const ticks = left.step ? Math.max(1, Math.round((left.ymax - left.ymin) / left.step)) : 5; // the gridlines serve both axes
  const step = niceCeil(((x.ymax2 ?? Math.max(hi, ymin)) - ymin || 1) / ticks);
  return { ymin, ymax: x.ymax2 ?? clean(ymin + step * ticks), step };
}

// ── value labels ──

/** Decimals an amount has (at most 2). */
export const decimalsOf = (v: number): number => [0, 1, 2].find((d) => Math.abs(+v.toFixed(d) - v) < 1e-9) ?? 2;

/** Decimals the chart's amounts are written with: as many as the finest one has (at most 2). */
export function labelDecimals(x: XyChart, right = false): number {
  return Math.max(0, ...x.series.flatMap((s, i) => (isRight(x, i) === right ? s.values.map(decimalsOf) : [])));
}

/** An amount in full (1,234.5), like the numbers of the axis. `signed` = a waterfall step. */
export function labelText(v: number, decimals: number, signed = false): string {
  const [int, frac] = Math.abs(v).toFixed(decimals).split(".");
  const digits = int.replace(/\B(?=(\d{3})+$)/g, ",") + (frac ? `.${frac}` : "");
  return (v < 0 ? "-" : signed ? "+" : "") + digits;
}

/** The amounts of a pie's slices: in groups of three digits (and all with the same decimals) where one reaches 1,000. */
const slicesGrouped = (values: readonly number[]) => values.some((v) => v >= 1000);
export const sliceTexts = (values: readonly number[]): string[] => values.map((v) => (slicesGrouped(values) ? labelText(v, Math.max(...values.map(decimalsOf))) : `${v}`));
export const sliceFormat = (values: readonly number[]): string => (slicesGrouped(values) ? labelFormat(Math.max(...values.map(decimalsOf))) : "General");

/** The same text as a PowerPoint number format. `sign` is written whatever the stored number's own sign is. */
export function labelFormat(decimals: number, sign?: "+" | "-"): string {
  const digits = `#,##0${decimals ? `.${"0".repeat(decimals)}` : ""}`;
  return sign ? `"${sign}"${digits};"${sign}"${digits}` : digits;
}

/** Whether an axis writes its numbers in groups of three digits: whole numbers that reach 1,000. (A format with groups
 *  has a fixed number of decimals, so an axis on parts of 1 keeps its plain numbers.) */
function grouped(r: { ymin: number; ymax: number; step?: number }): boolean {
  if (Math.max(Math.abs(r.ymin), Math.abs(r.ymax)) < 1000) return false;
  return r.step === undefined ? r.ymax - r.ymin >= 10 : Number.isInteger(r.step) && Number.isInteger(r.ymin);
}
/** A number of the axis, with all its decimals (#1057: 0.05 and 0.1 are two ticks). */
export function axisText(v: number, r: { ymin: number; ymax: number; step?: number }): string {
  return grouped(r) ? labelText(Math.round(v), 0) : `${+v.toFixed(6)}`;
}
/** The same text as a PowerPoint number format. */
export const axisFormat = (r: { ymin: number; ymax: number; step?: number }): string => (grouped(r) ? "#,##0" : "General");

// ── settings that cannot take effect ──

/** What the author asked for and the chart does not show, in words for the review list. */
export function settingProblems(x: XyChart): string[] {
  const out: string[] = [];
  const style = barStyle(x);
  if (x.horizontal && !isHorizontal(x)) out.push("horizontal（横棒）は棒だけのグラフで使えます。折れ線・面があるため、縦のまま描きます");
  if (x.style === "waterfall" && style !== "waterfall") out.push("style: waterfall（増減の内訳）は、棒（kind: bar）の系列で使えます。ふつうのグラフとして描きます");
  if (style === "waterfall" && x.series.length > 1) out.push(`style: waterfall は系列を 1 つだけ描きます。描かれない系列: ${x.series.slice(1).map((s, i) => s.name || `${i + 2} 番目`).join(" / ")}`);
  if (x.totals?.length && style !== "waterfall") out.push("totals（合計の棒）は style: waterfall のときだけ使います");
  const missing = (names: readonly string[] | undefined, known: readonly string[]) => (names ?? []).filter((n) => !known.includes(n));
  const lostTotals = style === "waterfall" ? missing(x.totals, x.categories) : [];
  if (lostTotals.length) out.push(`totals の名前が categories にありません: ${lostTotals.join(" / ")}`);
  const lost = missing(x.highlight, [...x.categories, ...x.series.map((s) => s.name).filter(Boolean)]);
  if (lost.length) out.push(`highlight の名前が categories にも系列名にもありません: ${lost.join(" / ")}`);
  if (style === "waterfall") {
    let level = 0;
    for (const b of barSpans(x)) {
      if (b.role === "total" && b.ci > 0 && Math.abs(b.value - level) > 1e-6 * Math.max(1, Math.abs(level))) {
        out.push(`合計の棒「${x.categories[b.ci]}」は ${b.value} ですが、そこまでの増減を足すと ${level} です`);
      }
      level = b.to;
    }
  }
  return out;
}
