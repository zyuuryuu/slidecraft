/**
 * xychart-marks.ts — #1126: where the things beside the bars and lines go: straight lines at a value, the marks of a
 * target per category, the growth arrow, the notes that point at a value, and the names at the line ends. Written
 * values make way for a line that would cross them; a note takes the nearest free place.
 *
 * xychart-extras says what there is to draw; diagram-xychart gives the plot. The native chart puts the same marks
 * over its own plot area (pptx-native-user-shapes). Inches of the layout. Pure logic (R2).
 */
import type { XyChart } from "./schema";
import { wrapWords } from "./chart-names";
import { estTextWidth, type Box } from "./draw-target";
import { barStyle, labelDecimals, labelText, isDim, isRight } from "./xychart-data";
import { along, clearValues, cross, inked, type LabelledBar, type PlacedValue } from "./xychart-labels";
import { groupsAbove, placeGroups, type GroupMark } from "./xychart-groups";
import { placeTable, tableBeside, type TableMarks } from "./xychart-table";
import { endNames, growthOf, notePoints } from "./xychart-extras";

type Pt = { x: number; y: number };
export interface MarkText extends Box { text: string }
export interface XyMarks {
  lines: { from: Pt; to: Pt; label?: MarkText }[];
  targets: (Box & { dim?: boolean })[];
  growth?: { from: Pt; to: Pt; pill: MarkText };
  notes: { box: Box; lines: string[]; from: Pt; to: Pt }[];
  groups: GroupMark[];
  table?: TableMarks;
  ends: (MarkText & { si: number; ci: number; color: string; dim?: boolean })[];
}

export const MARK_PT = 9;
export const GROWTH_PT = 10;
export const TARGET_THICK = 0.05;
/** One bar per category beside the targets: a mark reaches past that bar on both sides, so that it
 *  stands out from any colour; else it spans all bars of the category. */
export const targetAlone = (x: XyChart) => barStyle(x) === "clustered" && x.series.filter((s) => s.kind === "bar").length <= 1;
/** Part of a category's width that a target's mark takes. In PowerPoint its length is a line width, which stays when the
 *  reader makes the chart smaller; so it is short enough to keep off the bars beside it at half the size. */
export const targetShare = (x: XyChart) => (targetAlone(x) ? 0.6 : 0.66);
/** Part of a category's width its bars take, gaps between them included: less beside a mark that reaches past the bar. */
export const barsShare = (x: XyChart) => (targetAlone(x) && x.series.some((s) => s.kind === "target") ? 0.5 : 0.66);
/** What of that a bar itself fills. */
export const BAR_FILL = 0.84;
const ROW = 0.2; // a line of a note or a name at a line end
const PAD = 0.08;
const NOTE_MAX_W = 1.9;
const TICKS_W = 0.6; // the right axis' numbers
const GAP = 0.08;

const width = (text: string, pt: number) => estTextWidth(text, pt) / 72;
const noteLines = (text: string) => wrapWords(text, NOTE_MAX_W - 2 * PAD, MARK_PT);
/** The line's name and its value, once: a name that already says the value stays as it is. */
function lineLabel(x: XyChart, l: { value: number; label: string }): string {
  const value = labelText(l.value, Math.max(labelDecimals(x), Number.isInteger(l.value) ? 0 : 1));
  const said = (l.label.normalize("NFKC").match(/-?\d[\d,]*(?:\.\d+)?/g) ?? []).some((n) => Number(n.replace(/,/g, "")) === l.value);
  return said ? l.label : [l.label, value].filter(Boolean).join(" ");
}

/** Rows kept free above the plot of a chart `chartW` wide. */
export function marksHeadroom(x: XyChart | undefined, sideways: boolean, chartW: number): number {
  if (!x) return 0;
  const note = Math.max(0, ...notePoints(x).map((n) => noteLines(n.text).length * ROW + 0.25));
  const slotW = Math.max(0.3, (chartW - 1.2) / Math.max(1, x.categories.length)); // a little less than it will be
  return (growthOf(x) ? 0.46 : 0) + groupsAbove(x, slotW) + (sideways ? Math.max(x.lines?.length ? 0.26 : 0, tableBeside(x, chartW).head) : note);
}

/** Room right of the plot: the right axis, then the names of the lines and line ends; the table beside sideways bars. */
export function marksRight(x: XyChart | undefined, sideways: boolean, chartW: number): { ticks: number; names: number } {
  if (!x || sideways) return { ticks: 0, names: tableBeside(x, chartW).w };
  const names = [...endNames(x).map((e) => width(e.text, MARK_PT) * 1.05), ...(x.lines ?? []).map((l) => width(lineLabel(x, l), MARK_PT))];
  return { ticks: x.series.some((_, i) => isRight(x, i)) ? TICKS_W : 0, names: names.length ? Math.max(...names) + 0.15 : 0 };
}

export interface Plot {
  x0: number; x1: number; yTop: number; yBot: number;
  sideways: boolean;
  /** Centre of a category, and its size, along the categories. */
  slotAt: (ci: number) => number;
  slotW: number;
  /** Position of a value of series `si` along the value axis (undefined = the left axis). */
  at: (v: number, si?: number) => number;
  /** Top of the free rows above the plot. */
  ceiling: number;
  /** Width the chart is laid out for, its left edge, the width of sideways bars' names, the first free row below. */
  chartW: number; left: number; namesW: number; under: number;
  /** The colour given to a category. */
  own: (ci: number) => string | undefined;
  colors: readonly string[];
  bars: readonly LabelledBar[];
  polylines: readonly { si: number; pts: readonly Pt[] }[];
  values: PlacedValue[];
  /** The category names under the plot. */
  names: readonly Box[];
}

const boxOf = (a: Pt, b: Pt): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) });
function growthArrow(x: XyChart, p: Plot, values: readonly PlacedValue[], targets: readonly Box[], lines: readonly Box[]): XyMarks["growth"] {
  const g = growthOf(x);
  if (!g) return undefined;
  const things = [...values.map(inked), ...p.bars, ...targets, ...p.polylines.flatMap((l) => l.pts.map((q) => ({ x: q.x - 0.05, y: q.y - 0.05, w: 0.1, h: 0.1 })))];
  const top = (a: number, b: number) => Math.min(p.yBot, ...things.filter((t) => t.x < b && t.x + t.w > a).map((t) => t.y));
  const [xa, xb] = [p.slotAt(g.from), p.slotAt(g.to)];
  const [w, h] = [width(g.label, GROWTH_PT) + 0.3, 0.26];
  const half = p.slotW / 2;
  const GAP = 0.13; // room for the arrowhead
  let from = { x: xa, y: top(xa - half, xa + half) - GAP };
  let to = { x: xb, y: top(xb - half, xb + half) - GAP };
  const mid = (xa + xb) / 2;
  const yAt = (q: number) => from.y + ((to.y - from.y) * (q - xa)) / (xb - xa);
  const spots = things.flatMap((t) => [t.x, t.x + t.w].filter((q) => q > xa && q < xb).map((q) => ({ q, y: t.y - GAP })));
  const pillTop = top(mid - w / 2, mid + w / 2) - GAP - h / 2;
  let lift = Math.max(0, yAt(mid) - pillTop, ...spots.map((s) => yAt(s.q) - s.y));
  for (const l of lines) if (Math.abs(yAt(mid) - lift - l.y) < h / 2 + 0.04) lift = yAt(mid) - l.y + h / 2 + 0.04; // the words stay off a target line
  const highest = p.ceiling + h / 2;
  // Under a low ceiling the arrow gets flatter, never lower: everything it passes ends below the ceiling.
  from = { x: xa, y: Math.max(highest, from.y - lift) };
  to = { x: xb, y: Math.max(highest, to.y - lift) };
  return { from, to, pill: { x: mid - w / 2, y: yAt(mid) - h / 2, w, h, text: g.label } };
}

/** Each note at the free place nearest to its point; the line to it does not run over a text or another note. */
function placeNotes(x: XyChart, p: Plot, solid: readonly Box[], texts: readonly Box[], arrow: readonly Box[]): XyMarks["notes"] {
  const out: XyMarks["notes"] = [];
  for (const n of notePoints(x)) {
    const at = p.at(n.value, n.si);
    const to = p.sideways ? { x: at, y: p.slotAt(n.ci) } : { x: p.slotAt(n.ci), y: at };
    const lines = noteLines(n.text);
    const [w, h] = [Math.max(...lines.map((l) => width(l, MARK_PT))) + 2 * PAD + 0.04, lines.length * ROW + 0.1];
    const taken = [...solid, ...texts, ...out.map((o) => o.box)];
    let best: { cost: number; box: Box; from: Pt } | undefined;
    for (let bx = p.x0 + 0.05; bx + w <= Math.max(p.x1, p.x0 + 0.05 + w + 0.01); bx += 0.1) {
      for (let by = p.ceiling; by + h <= p.yBot - 0.05; by += 0.1) {
        const box = { x: bx, y: by, w, h };
        const from = { x: Math.min(bx + w, Math.max(bx, to.x)), y: Math.min(by + h, Math.max(by, to.y)) };
        const reach = Math.hypot(from.x - to.x, from.y - to.y);
        if (reach < 0.3) continue;
        // from the middle of a side when the point is beyond it, so the line leaves the box square to its edge
        if (from.x > bx && from.x < bx + w) from.x = (from.x + bx + w / 2) / 2;
        if (from.y > by && from.y < by + h) from.y = by + h / 2;
        const over = taken.filter((t) => cross(box, t, 0.05)).length;
        const path = along(from, to).slice(0, -3);
        // the last stretch too: the number beside the very point the arrow goes to
        const cut = [...texts, ...out.map((o) => o.box)].filter((t) => along(from, to).some((q) => cross(q, t, 0.02))).length * 2 + (p.bars.some((b) => path.some((q) => cross(q, b))) ? 1 : 0);
        const through = arrow.some((t) => path.some((q) => cross(q, t))) ? 1 : 0;
        const cost = over * 100 + (cut + through) * 4 + reach + (by > to.y ? 0.4 : 0);
        if (!best || cost < best.cost) best = { cost, box, from };
      }
    }
    if (!best) best = { cost: 0, box: { x: p.x0, y: p.ceiling, w, h }, from: { x: p.x0 + w / 2, y: p.ceiling + h } };
    const [dx, dy] = [best.from.x - to.x, best.from.y - to.y];
    const d = Math.hypot(dx, dy) || 1;
    out.push({ box: best.box, lines, from: best.from, to: { x: to.x + (dx / d) * 0.07, y: to.y + (dy / d) * 0.07 } });
  }
  return out;
}

/** Texts in one column, moved apart as little as needed and kept between `top` and `bottom`. */
function apart<T extends MarkText>(items: T[], top: number, bottom: number): T[] {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) sorted[i].y = Math.max(sorted[i].y, sorted[i - 1].y + ROW);
  for (let i = sorted.length - 1, limit = bottom - ROW; i >= 0; i--, limit = sorted[i + 1].y - ROW) sorted[i].y = Math.max(top, Math.min(sorted[i].y, limit));
  return items;
}

/** The bracket and its words. */
const groupBox = (g: GroupMark): Box => {
  const [x, y] = [Math.min(g.box.x, ...g.pts.map((q) => q.x)), Math.min(g.box.y, ...g.pts.map((q) => q.y))];
  return { x, y, w: Math.max(g.box.x + g.box.w, ...g.pts.map((q) => q.x)) - x, h: Math.max(g.box.y + g.box.h, ...g.pts.map((q) => q.y)) - y };
};

export function placeMarks(x: XyChart, p: Plot): { marks: XyMarks; values: PlacedValue[] } {
  const room = marksRight(x, p.sideways, p.chartW);
  const column = p.x1 + room.ticks + GAP;
  const lines = (x.lines ?? []).map((l): XyMarks["lines"][number] => {
    const v = p.at(l.value);
    const text = lineLabel(x, l);
    if (!p.sideways) return { from: { x: p.x0, y: v }, to: { x: p.x1, y: v }, label: { x: column, y: v - ROW / 2, w: room.names, h: ROW, text } };
    const w = width(text, MARK_PT) + 0.1;
    return { from: { x: v, y: p.yTop - 0.04 }, to: { x: v, y: p.yBot }, label: { x: Math.min(p.x1 + 0.2 - w, v - w / 2), y: p.yTop - 0.04 - ROW, w, h: ROW, text } };
  });
  const targets = x.series.flatMap((s, si) => (s.kind !== "target" ? [] : s.values.slice(0, x.categories.length).map((v, ci) => {
    const size = p.slotW * targetShare(x);
    const [a, start] = [p.at(v), p.slotAt(ci) - size / 2];
    // The mark ends at the value.
    const box = p.sideways ? { x: v < 0 ? a : a - TARGET_THICK, y: start, w: TARGET_THICK, h: size } : { x: start, y: v < 0 ? a - TARGET_THICK : a, w: size, h: TARGET_THICK };
    return { ...box, ...(isDim(x, si) ? { dim: true } : {}) };
  })));
  const ends = endNames(x).map(({ si, ci, text }) => {
    const y = p.at(x.series[si].values[ci], si);
    return { si, ci, text, x: column, y: y - ROW / 2, w: room.names, h: ROW, color: p.colors[si % p.colors.length], ...(isDim(x, si) ? { dim: true } : {}) };
  });
  apart([...ends, ...(p.sideways ? [] : lines.flatMap((l) => (l.label ? [l.label] : [])))], p.yTop - ROW / 2, p.yBot + ROW / 2);

  const lineBoxes = lines.map((l) => boxOf(l.from, l.to));
  const named = new Set(ends.map((e) => `${e.si},${e.ci}`)); // the name at the end already says this value
  const values = clearValues(p.values.filter((v) => !v.of || !named.has(`${v.of.si},${v.of.ci}`)), { blocks: [...p.names, ...lineBoxes, ...targets], bars: p.bars, lines: p.polylines });
  const things = [...values.map(inked), ...p.bars, ...targets, ...p.polylines.flatMap((l) => l.pts.map((q) => ({ x: q.x, y: q.y - 0.05, w: 0, h: 0.1 })))];
  const topOf = (a: number, b: number) => Math.min(p.yBot, ...things.filter((t) => t.x < b && t.x + t.w > a).map((t) => t.y));
  const groups = placeGroups(x, { slotAt: p.slotAt, slotW: p.slotW, left: p.x0 - p.namesW }, topOf);
  const litColor = (ci: number) => (x.highlight?.includes(x.categories[ci]) ? p.own(ci) ?? p.colors[Math.max(0, x.series.findIndex((s) => s.kind === "bar")) % p.colors.length] : undefined);
  const table = placeTable(x, { ...p, left: p.sideways ? p.x0 - p.namesW : p.left }, litColor);
  const growth = growthArrow(x, p, values, [...targets, ...groups.map(groupBox)], lineBoxes);
  const texts = [...values.map(inked), ...ends, ...groups.map(groupBox), ...(growth ? [growth.pill] : []), ...lines.flatMap((l) => (l.label ? [l.label] : []))];
  const arrow = growth ? along(growth.from, growth.to) : [];
  const solid = [
    ...p.bars, ...lineBoxes, ...targets, ...arrow,
    ...p.polylines.flatMap((l) => l.pts.slice(1).flatMap((q, i) => along(l.pts[i], q))),
  ];
  return { marks: { lines, targets, growth, groups, ...(table ? { table } : {}), notes: placeNotes(x, p, solid, texts, arrow), ends }, values };
}
