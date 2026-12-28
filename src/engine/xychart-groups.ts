/**
 * xychart-groups.ts — a bracket over several bars with a few words (`groups`: "these three: +7"): above upright bars,
 * left of the names of sideways ones. A bracket inside or across another takes the next level out. The brackets are
 * shapes over the chart in both forms (xychart-marks-paint). Inches of the chart's layout. Pure logic (R2).
 */
import type { XyChart } from "./schema-charts";
import { wrapWords } from "./chart-names";
import { estTextWidth, type Box } from "./draw-target";
import { isHorizontal } from "./xychart-data";

type Pt = { x: number; y: number };
export interface GroupMark { /** the bracket: end, corner, corner, end */ pts: [Pt, Pt, Pt, Pt]; box: Box; lines: string[]; align: "center" | "right" }

export const GROUP_PT = 10;
const LINE = 0.19;
const TICK = 0.07;
/** Between the topmost thing under a bracket and the ends of the bracket. */
const CLEAR = 0.05;
const LABEL_MAX = 1.3; // left of sideways bars

interface Span { from: number; to: number; level: number; label: string }

/** The groups whose ends are in the chart, inner ones first; `level` 0 is next to the bars. */
export function groupSpans(x: XyChart | undefined): Span[] {
  const found = (x?.groups ?? []).flatMap((g) => {
    const [a, b] = [x!.categories.indexOf(g.from), x!.categories.indexOf(g.to)];
    return a < 0 || b < 0 ? [] : [{ from: Math.min(a, b), to: Math.max(a, b), label: g.label.trim() }];
  }).sort((a, b) => a.to - a.from - (b.to - b.from) || a.from - b.from);
  const out: Span[] = [];
  for (const g of found) {
    const under = out.filter((o) => o.from <= g.to && g.from <= o.to).map((o) => o.level);
    out.push({ ...g, level: under.length ? Math.max(...under) + 1 : 0 });
  }
  return out;
}

const labelLines = (label: string, w: number) => wrapWords(label, w, GROUP_PT);
const widthOf = (ls: readonly string[]) => Math.max(0, ...ls.map((l) => estTextWidth(l, GROUP_PT) / 72 + 0.03));
const levels = (spans: readonly Span[]) => Math.max(-1, ...spans.map((s) => s.level)) + 1;
/** Words above an upright group may stand out over its ends a little, not over the whole chart. */
const wordRows = (s: Span, slotW: number) => labelLines(s.label, Math.max(1.6, (s.to - s.from + 1) * slotW * 1.1));

const levelH = (spans: readonly Span[], slotW: number, level: number) =>
  Math.max(...spans.filter((s) => s.level === level).map((s) => wordRows(s, slotW).length)) * LINE + TICK + CLEAR + 0.03;

/** Rows kept free above upright bars. */
export function groupsAbove(x: XyChart | undefined, slotW: number): number {
  if (!x || isHorizontal(x)) return 0;
  const spans = groupSpans(x);
  return Array.from({ length: levels(spans) }, (_, l) => levelH(spans, slotW, l)).reduce((a, b) => a + b, 0);
}
/** Room kept free left of the names of sideways bars. */
export function groupsLeft(x: XyChart | undefined): number {
  if (!x || !isHorizontal(x)) return 0;
  const spans = groupSpans(x);
  return levels(spans) * sideW(spans);
}
const sideW = (spans: readonly Span[]) => widthOf(spans.flatMap((s) => labelLines(s.label, LABEL_MAX))) + TICK + CLEAR + 0.08;

/** @param topOf the top of what stands between two places along the categories */
export function placeGroups(x: XyChart, p: { slotAt: (ci: number) => number; slotW: number; left: number }, topOf: (a: number, b: number) => number): GroupMark[] {
  const spans = groupSpans(x);
  const ends = (s: Span) => [p.slotAt(s.from) - p.slotW * 0.4, p.slotAt(s.to) + p.slotW * 0.4] as const;
  if (isHorizontal(x)) {
    const w = sideW(spans);
    return spans.map((s) => {
      const [a, b] = ends(s);
      const lines = labelLines(s.label, LABEL_MAX);
      const at = p.left - CLEAR - s.level * w;
      const [tw, h] = [w - TICK - CLEAR - 0.05, lines.length * LINE];
      return { pts: [{ x: at, y: a }, { x: at - TICK, y: a }, { x: at - TICK, y: b }, { x: at, y: b }], box: { x: at - TICK - 0.05 - tw, y: (a + b) / 2 - h / 2, w: tw, h }, lines, align: "right" };
    });
  }
  const out: GroupMark[] = [];
  let floor = Infinity; // the brackets of one level stand in one line, over all that is under them
  for (let level = 0; level < levels(spans); level++) {
    const row = spans.filter((s) => s.level === level).map((s) => {
      const [a, b] = ends(s);
      const lines = wordRows(s, p.slotW);
      const [w, h, mid] = [widthOf(lines) + 0.04, lines.length * LINE, (a + b) / 2];
      return { a, b, lines, w, h, mid, top: Math.min(topOf(a, b), topOf(mid - w / 2, mid + w / 2) + TICK) };
    });
    const y = Math.min(floor, ...row.map((r) => r.top)) - CLEAR; // where the ends of the brackets stand
    for (const { a, b, lines, w, h, mid } of row) {
      out.push({ pts: [{ x: a, y }, { x: a, y: y - TICK }, { x: b, y: y - TICK }, { x: b, y }], box: { x: mid - w / 2, y: y - TICK - 0.02 - h, w, h }, lines, align: "center" });
    }
    floor = Math.min(...out.map((o) => o.box.y));
  }
  return out;
}

/** Groups that are not drawn. */
export function groupProblems(x: XyChart): string[] {
  const lost = (x.groups ?? []).flatMap((g) => [g.from, g.to]).filter((n) => !x.categories.includes(n));
  return lost.length ? [`groups（棒のくくり）の名前が categories にないため、描かないくくりがあります: ${[...new Set(lost)].join(" / ")}`] : [];
}
