/**
 * xychart-extras.ts — #1126: what a chart says beside its bars and lines, before any position: the growth arrow and
 * its percentage, the points the notes are about, the names at the line ends, and what cannot take effect.
 *
 * The painter, the native chart and the diagnostics read these functions (R8). Pure logic (R2).
 */
import type { XyChart } from "./schema-charts";
import { colorProblems } from "./chart-own-colors";
import { groupProblems } from "./xychart-groups";
import { tableProblems } from "./xychart-table";
import { barSpans, barStyle, isHorizontal, isRight, labelDecimals, labelText, oneBarEach, reachedValues } from "./xychart-data";

export interface Growth { from: number; to: number; label: string }

/** The value a category reaches: of series `si`, or of the whole pile when the bars are stacked. */
export function reached(x: XyChart, ci: number, si: number): number | undefined {
  const own = reachedValues(x).filter((r) => r.ci === ci);
  if (barStyle(x) === "stacked" && x.series[si]?.kind === "bar") return Math.max(...barSpans(x).filter((b) => b.ci === ci).map((b) => b.to));
  return own.find((r) => r.si === si)?.at;
}

const seriesIndex = (x: XyChart, name: string | undefined) => (name ? x.series.findIndex((s) => s.name === name) : x.series.findIndex((s, i) => s.kind !== "target" && !isRight(x, i)));

/** `+76%`; under 10 % with one decimal, so that a small change does not read as none. */
function percent(from: number, to: number): string {
  const p = (to / from - 1) * 100;
  const text = Math.abs(p) < 9.95 ? p.toFixed(1).replace(/\.0$/, "") : p.toFixed(0);
  return `${p > 0 ? "+" : ""}${text}%`;
}

/** The growth arrow, or why there is none. */
function growth(x: XyChart): Growth | string | undefined {
  if (!x.growth) return undefined;
  if (isHorizontal(x)) return "growth（伸び率の矢印）は縦のグラフで使えます。横棒のため、矢印は描きません";
  if (barStyle(x) === "percent" || barStyle(x) === "range") return `growth（伸び率の矢印）は style: ${x.style} のグラフでは描きません`;
  if (x.series.some((_, i) => isRight(x, i))) return "growth（伸び率の矢印）は、右の軸の折れ線と重なるため描きません";
  const si = seriesIndex(x, x.growth.series);
  const index = (name: string | undefined, other: number) => (name === undefined ? other : x.categories.indexOf(name));
  const [from, to] = [index(x.growth.from, 0), index(x.growth.to, x.categories.length - 1)];
  const lost = [si < 0 ? x.growth.series : "", from < 0 ? x.growth.from : "", to < 0 ? x.growth.to : ""].filter(Boolean);
  if (lost.length) return `growth の名前がグラフにありません: ${lost.join(" / ")}`;
  if (from >= to) return "growth は、左の項目から右の項目へ書いてください（from が to より後か、項目が 1 つです）";
  const [a, b] = [reached(x, from, si), reached(x, to, si)];
  if (a === undefined || b === undefined) return "growth の項目に値がないため、矢印は描きません";
  if (x.growth.label) return { from, to, label: x.growth.label };
  return a > 0 && b >= 0 ? { from, to, label: percent(a, b) } : "growth の伸び率は、始まりの値が 0 以下だと計算できません。label に言葉を書いてください";
}
export function growthOf(x: XyChart): Growth | undefined {
  const g = growth(x);
  return typeof g === "object" ? g : undefined;
}

export interface NotePoint { si: number; ci: number; value: number; text: string }
/** The notes whose point is in the chart. */
export function notePoints(x: XyChart): NotePoint[] {
  return (x.notes ?? []).flatMap((n) => {
    const [si, ci] = [seriesIndex(x, n.series), x.categories.indexOf(n.at)];
    const value = si < 0 || ci < 0 ? undefined : reached(x, ci, si);
    return value === undefined || !n.text.trim() ? [] : [{ si, ci, value, text: n.text.trim() }];
  });
}

/** Whether the lines carry their names at their ends, instead of a legend. */
export const namesAtEnds = (x: XyChart): boolean => x.legend === "end" && x.series.some((s) => s.kind === "line") && barStyle(x) !== "waterfall";

/** The name and last value of each line. */
export function endNames(x: XyChart): { si: number; ci: number; text: string }[] {
  if (!namesAtEnds(x)) return [];
  return x.series.flatMap((s, si) => {
    const ci = Math.min(s.values.length, x.categories.length) - 1;
    return s.kind === "line" && ci >= 0 ? [{ si, ci, text: [s.name, labelText(s.values[ci], labelDecimals(x, isRight(x, si)))].filter(Boolean).join(" ") }] : [];
  });
}

/** The series listed in the legend. */
export function legendSeries(x: XyChart): number[] {
  const all = barStyle(x) === "waterfall" ? [] : x.series.map((_, i) => i);
  const range = barStyle(x) === "range";
  const own = all.filter((i) => !(namesAtEnds(x) && x.series[i].kind === "line") && !(range && x.series[i].kind === "bar"));
  // Alone, a series needs a name only beside lines that carry theirs or a second kind of thing in the plot.
  return own.length > 1 || (own.length === 1 && all.length > (range ? 2 : 1)) ? own : [];
}

/** What the author asked for and the chart does not show. */
export function extraProblems(x: XyChart): string[] {
  const out: string[] = [];
  const g = growth(x);
  if (typeof g === "string") out.push(g);
  if (x.style === "range" && barStyle(x) !== "range") out.push("style: range（範囲の棒）は、棒の系列を 2 つ（下限と上限）書きます。ふつうの棒として描きます");
  const lostAxis = x.series.filter((s, i) => s.axis === "right" && !isRight(x, i));
  if (lostAxis.length) out.push(`axis: right（右の軸）は、左の軸の系列がある縦のグラフの折れ線（kind: line）で使えます。左の軸で描く系列: ${lostAxis.map((s) => s.name || s.kind).join(" / ")}`);
  if ((x.ylabel2 || x.ymin2 !== undefined || x.ymax2 !== undefined) && !x.series.some((_, i) => isRight(x, i))) out.push("ylabel2 / ymin2 / ymax2 は、axis: right の系列があるときだけ使います");
  if (x.legend === "end" && !namesAtEnds(x)) out.push("legend: end（線の端の名前）は、折れ線（kind: line）のグラフで使えます。凡例のまま描きます");
  const shown = notePoints(x).length;
  if ((x.notes?.length ?? 0) > shown) {
    const lost = x.notes!.filter((n) => notePoints({ ...x, notes: [n] }).length === 0).map((n) => [n.series, n.at].filter(Boolean).join("・"));
    out.push(`notes（注釈）の指す点がグラフにないため、描かない注釈があります: ${lost.join(" / ")}`);
  }
  out.push(...tableProblems(x), ...groupProblems(x), ...colorProblems(x.colors, [...x.series.map((s) => s.name).filter(Boolean), ...(oneBarEach(x) ? x.categories : [])]));
  return out;
}
