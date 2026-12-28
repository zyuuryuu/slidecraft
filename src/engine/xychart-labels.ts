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
  /** Other places it can go, best first. */
  alts?: (Partial<Box> & { align?: PlacedValue["align"]; place: LabelPosition })[];
  /** Set when it went to one of them. */
  place?: LabelPosition;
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
const within = (a: Box, b: Box) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;

interface Around { blocks: readonly Box[]; bars: readonly LabelledBar[]; points: readonly { x: number; y: number }[] }
const MOST = 1024; // combinations tried per category

export function clearValues(values: readonly PlacedValue[], { blocks, bars, points }: Around): PlacedValue[] {
  const dots = points.map((p) => ({ x: p.x - 0.05, y: p.y - 0.05, w: 0.1, h: 0.1 }));
  const things = [...blocks, ...dots];
  const out = [...values];
  const own = (v: PlacedValue) => things.filter((t) => cross(inked(v), t)).length;
  const edge = (v: PlacedValue) => bars.filter((b) => cross(inked(v), b) && !within(inked(v), b)).length;
  for (const ci of new Set(values.flatMap((v) => (v.alts && v.of ? [v.of.ci] : [])))) {
    const movable = out.flatMap((v, i) => (v.alts && v.of?.ci === ci ? [i] : []));
    const fixed = out.filter((_, i) => !movable.includes(i));
    const near = (v: PlacedValue) => fixed.filter((f) => cross(inked(v), inked(f))).length;
    const pairs = (set: readonly PlacedValue[]) => set.reduce((n, v, i) => n + set.slice(i + 1).filter((o) => cross(inked(v), inked(o))).length, 0);
    const now = movable.map((i) => out[i]);
    if (pairs(now) + now.reduce((n, v) => n + own(v) + near(v), 0) === 0) continue;
    const options = now.map((v) => [v, ...v.alts!.map((a): PlacedValue => ({ ...v, ...a }))]);
    let sets: PlacedValue[][] = [[]];
    for (const o of options) sets = sets.flatMap((s) => (sets.length * o.length > MOST ? [[...s, o[0]]] : o.map((v) => [...s, v])));
    const cost = (set: readonly PlacedValue[]) => pairs(set) * 10
      + set.reduce((n, v, i) => n + (own(v) + near(v)) * 8 + edge(v) * 3 + options[i].indexOf(v) * 0.5, 0);
    const best = sets.map((s) => ({ s, c: cost(s) })).reduce((a, b) => (b.c < a.c ? b : a)).s;
    best.forEach((v, k) => {
      const bar = v.place || v !== now[k] ? bars.find((b) => within(inked(v), b)) : undefined;
      out[movable[k]] = bar ? { ...v, on: { color: bar.color, ...(bar.dim ? { dim: true } : {}) } } : v;
    });
  }
  return out;
}
