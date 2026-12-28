/**
 * xychart-labels.ts — #1129, #1126: written values that would run into each other, into a line's points or into a
 * target line go to another place PowerPoint offers for a label: a bar's value inside the end of the bar, a point's
 * below or beside it. Values that touch nothing stay where they are. The native chart takes the same places
 * (`place`). Pure logic (R2).
 */
import { estTextWidth, type Box } from "./draw-target";
import type { LabelPosition } from "./pptx-native-chart-base";

interface Fill { color: string; dim?: boolean }
export type LabelledBar = Box & Fill;

/** A written value; `on` = the fill it lies on (absent: the page). */
export interface PlacedValue extends Box {
  text: string; pt: number; align: "left" | "center" | "right"; bold?: boolean;
  on?: Fill;
  of?: { si: number; ci: number };
  /** The piece of a stacked bar it says; `aside` = it stands beside the bar (stacked-values). */
  piece?: { si: number; ci: number };
  aside?: true;
  /** The middle of the piece it stands beside. */
  beside?: { x: number; y: number };
  /** Other places it can go, best first. */
  alts?: (Partial<Box> & { align?: PlacedValue["align"]; place: LabelPosition })[];
  /** Set when it went to one of them. */
  place?: LabelPosition;
  /** The line it belongs to, beside bars: written in that line's colour. */
  says?: Fill;
  /** It lies over a bar, on a ground in the page's colour. */
  plate?: boolean;
}

/** Places of a point's value other than above it. */
export function beside(p: { x: number; y: number }): NonNullable<PlacedValue["alts"]> {
  return [
    { place: "b", y: p.y + 0.06 },
    { place: "r", x: p.x + 0.09, y: p.y - 0.1, align: "left" },
    { place: "l", x: p.x - 0.99, y: p.y - 0.1, align: "right" },
  ];
}

export const cross = (a: Box, b: Box, gap = 0) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;
/** The text itself inside its box. */
export function inked(v: PlacedValue): Box {
  const w = estTextWidth(v.text, v.pt) / 72;
  const x = v.align === "left" ? v.x : v.align === "right" ? v.x + v.w - w : v.x + (v.w - w) / 2;
  return { x, y: v.y + 0.02, w, h: v.h - 0.04 };
}
/** A slanted line as small boxes. */
export const along = (a: { x: number; y: number }, b: { x: number; y: number }): Box[] => {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.08));
  return Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n - 0.02, y: a.y + ((b.y - a.y) * i) / n - 0.02, w: 0.04, h: 0.04 }));
};
/** A line's width and the edge a line over bars gets (pt). */
export const LINE_PT = 2;
export const LINE_EDGE_PT = 1.25;
export const overBars = (pts: readonly { x: number; y: number }[], bars: readonly Box[]) => pts.slice(1).some((p, i) => along(pts[i], p).some((q) => bars.some((b) => cross(q, b))));
/** The ground under a value that lies over a bar. */
export function plateOf(v: PlacedValue): Box {
  const t = inked(v);
  return { x: t.x - 0.04, y: v.y + 0.015, w: t.w + 0.08, h: v.h - 0.03 };
}
const within = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

interface Around { blocks: readonly Box[]; bars: readonly LabelledBar[]; lines: readonly { si: number; pts: readonly { x: number; y: number }[] }[] }
const MOST = 1024; // combinations tried per category
/** Values of one series of bars in different places cost this much: less than any two things on each other. */
const UNEVEN = 7;
/** A number on its own line: more than any move away from it. */
const OWN_LINE = 2;

/** Each category's movable values at their cheapest places. */
function settle(values: readonly PlacedValue[], { blocks, bars, lines }: Around): { values: PlacedValue[]; cost: number } {
  const dots = lines.flatMap((l) => l.pts.map((p) => ({ x: p.x - 0.05, y: p.y - 0.05, w: 0.1, h: 0.1 })));
  const things = [...blocks, ...dots];
  const runs = lines.map((l) => ({ si: l.si, boxes: l.pts.slice(1).flatMap((p, i) => along(l.pts[i], p)) }));
  const out = [...values];
  const own = (v: PlacedValue) => things.filter((t) => cross(inked(v), t)).length + runs.filter((r) => r.si !== v.of?.si && r.boxes.some((b) => cross(inked(v), b))).length;
  const ofLine = (v: PlacedValue) => lines.some((l) => l.si === v.of?.si);
  // the line of the number itself, on its way to the next point
  const onOwn = (v: PlacedValue) => (runs.some((r) => r.si === v.of?.si && r.boxes.some((b) => cross(inked(v), b))) ? OWN_LINE : 0);
  // a line's number brings a ground along, which would cut a notch into the bar's end
  const edge = (v: PlacedValue) => { const t = ofLine(v) ? plateOf(v) : inked(v); return bars.filter((b) => cross(t, b) && !within(t, b)).length; };
  let total = 0;
  for (const ci of new Set(values.flatMap((v) => (v.alts && v.of ? [v.of.ci] : [])))) {
    const movable = out.flatMap((v, i) => (v.alts && v.of?.ci === ci ? [i] : []));
    const fixed = out.filter((_, i) => !movable.includes(i));
    const near = (v: PlacedValue) => fixed.filter((f) => cross(inked(v), inked(f))).length;
    const pairs = (set: readonly PlacedValue[]) => set.reduce((n, v, i) => n + set.slice(i + 1).filter((o) => cross(inked(v), inked(o))).length, 0);
    const now = movable.map((i) => out[i]);
    if (pairs(now) + now.reduce((n, v) => n + own(v) + near(v) + onOwn(v) + (ofLine(v) ? edge(v) : 0), 0) === 0) continue;
    const options = now.map((v) => [v, ...v.alts!.map((a): PlacedValue => ({ ...v, ...a }))]);
    let sets: PlacedValue[][] = [[]];
    for (const o of options) sets = sets.flatMap((s) => (sets.length * o.length > MOST ? [[...s, o[0]]] : o.map((v) => [...s, v])));
    const cost = (set: readonly PlacedValue[]) => pairs(set) * 10
      + set.reduce((n, v, i) => n + (own(v) + near(v)) * 8 + edge(v) * 3 + onOwn(v) + options[i].indexOf(v) * 0.5, 0);
    const best = sets.map((s) => ({ s, c: cost(s) })).reduce((a, b) => (b.c < a.c ? b : a));
    total += best.c;
    best.s.forEach((v, k) => (out[movable[k]] = v));
  }
  // what stands still counts too: a bar's value that was given its place, under a line or a point
  for (const v of out) if (!v.alts) total += own(v) * 8;
  return { values: out, cost: total };
}

export function clearValues(values: readonly PlacedValue[], around: Around): PlacedValue[] {
  const { bars, lines } = around;
  const ofLine = (v: PlacedValue) => lines.some((l) => l.si === v.of?.si);
  const free = settle(values, around);
  const moved = (v: PlacedValue, i: number) => v !== values[i] && !ofLine(v);
  let best = free;
  // The values of bars stay in one row of places: one that has to move takes the others with it.
  if (free.values.some(moved)) {
    const ofBars = values.filter((v) => v.of && !ofLine(v));
    const places = ofBars.every((v) => v.alts) ? [undefined, ...ofBars[0].alts!.map((a) => a.place)] : [];
    const even = places.map((place, i) => {
      const set = settle(values.map((v) => {
        if (!v.of || ofLine(v)) return v;
        const { alts, ...rest } = v;
        return { ...rest, ...alts?.find((a) => a.place === place) };
      }), around);
      return { ...set, cost: set.cost + i * 0.5 * ofBars.length };
    });
    best = even.reduce((a, b) => (b.cost < a.cost ? b : a), { ...free, cost: free.cost + UNEVEN });
  }
  return best.values.map((v, i) => {
    if (ofLine(v)) return bars.some((b) => cross(inked(v), b)) ? { ...v, plate: true } : v;
    const bar = v !== values[i] && v.place ? bars.find((b) => within(inked(v), b)) : undefined;
    return bar ? { ...v, on: { color: bar.color, ...(bar.dim ? { dim: true } : {}) } } : v;
  });
}
