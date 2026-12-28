/**
 * scatter-data.ts — #1062: what a scatter / bubble chart shows, before any position: the two axis ranges, the axis
 * names, which points fade, and the settings that cannot take effect. The painter (diagram-scatter), the native
 * chart (pptx-native-scatter) and the diagnostics read these functions (R8). Pure logic (R2).
 */
import { colorProblems } from "./chart-own-colors";
import type { Scatter } from "./schema-charts";
import { niceCeil } from "./xychart-data";

type Point = Scatter["series"][number]["points"][number];
export interface AxisRange { min: number; max: number; step: number }
export const asValueRange = (r: AxisRange) => ({ ymin: r.min, ymax: r.max, step: r.step });

export const allPoints = (s: Scatter): (Point & { si: number })[] => s.series.flatMap((r, si) => r.points.map((p) => ({ ...p, si })));

/** One point with a size makes the whole chart a bubble chart. */
export const isBubble = (s: Scatter): boolean => allPoints(s).some((p) => p.size !== undefined);

/** Whole steps around the values with room for the marks at the ends; from 0 unless the values sit far from it. */
function axisRange(values: readonly number[], room: number, min?: number, max?: number): AxisRange {
  const lo = Math.min(...(values.length ? values : [0]));
  const hi = Math.max(...(values.length ? values : [1]));
  const pad = (hi - lo || Math.abs(hi) || 1) * room;
  const from = min ?? (lo >= 0 && lo - pad <= hi * 0.35 ? 0 : lo - pad);
  const to = Math.max(max ?? hi + pad, from + 1e-9);
  const step = niceCeil((to - from) / 5);
  const whole = (v: number, round: (n: number) => number) => +(round(v / step) * step).toPrecision(12);
  const a = min ?? whole(from + 1e-9 * step, Math.floor);
  const b = max ?? whole(to - 1e-9 * step, Math.ceil);
  return { min: a, max: b <= a ? a + step : b, step };
}

export function scatterRanges(s: Scatter): { x: AxisRange; y: AxisRange } {
  const pts = allPoints(s);
  const room = isBubble(s) ? 0.15 : 0.08;
  return {
    x: axisRange(pts.map((p) => p.x), room, s.xmin, s.xmax),
    y: axisRange(pts.map((p) => p.y), room, s.ymin, s.ymax),
  };
}

/** What the size of a circle means, in words. */
export const sizeNote = (sizeLabel: string): string => `円の大きさ：${sizeLabel}`;

/** Said in the figure when the smallest circles are drawn larger than their size. */
export const RAISED_NOTE = "（小さい円は実際より大きく表示）";

/** The radius of a circle whose AREA is `size`; the largest is a quarter of the shorter plot side wide, as PowerPoint
 *  draws bubbles. */
export const bubbleRadius = (size: number | undefined, largest: number, shorter: number): number =>
  Math.max(0.03, (shorter / 8) * Math.sqrt(Math.max(0, size ?? 0) / (largest || 1)));

/** The x axis name, followed by what the size of a bubble means. */
export function xAxisName(s: Scatter): string {
  const size = isBubble(s) && s.sizeLabel ? `（${sizeNote(s.sizeLabel)}）` : "";
  return `${s.xlabel}${size}`;
}

/** Whether a point (or, without `label`, a whole series) is out of the highlight. */
export function isPointDim(s: Scatter, si: number, label?: string): boolean {
  const names = s.highlight;
  if (!names?.length || names.includes(s.series[si].name)) return false;
  return label === undefined ? !s.series[si].points.some((p) => names.includes(p.label)) : !names.includes(label);
}

export function scatterOutside(s: Scatter): string[] {
  const { x, y } = scatterRanges(s);
  return allPoints(s).flatMap((p, i) =>
    p.x < x.min || p.x > x.max || p.y < y.min || p.y > y.max ? [`${p.label || `${i + 1} 番目の点`}（${p.x}, ${p.y}）`] : []);
}

export function scatterProblems(s: Scatter): string[] {
  const out: string[] = [];
  const pts = allPoints(s);
  const known = [...pts.map((p) => p.label), ...s.series.map((r) => r.name)].filter(Boolean);
  const lost = (s.highlight ?? []).filter((n) => !known.includes(n));
  if (lost.length) out.push(`highlight の名前が点にも系列名にもありません: ${lost.join(" / ")}`);
  out.push(...colorProblems(s.colors, s.series.map((r) => r.name).filter(Boolean)));
  const noSize = isBubble(s) ? pts.flatMap((p, i) => (p.size === undefined || p.size <= 0 ? [p.label || `${i + 1} 番目の点`] : [])) : [];
  if (noSize.length) out.push(`円の大きさ（size）が無いか 0 以下の点があり、大きさを比べられません: ${noSize.join(" / ")}`);
  if (s.sizeLabel && !isBubble(s)) out.push("sizeLabel（円の大きさの意味）は、点に size があるときだけ表示します");
  return out;
}
