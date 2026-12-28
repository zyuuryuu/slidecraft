/**
 * stacked-values.ts — #1223: the numbers of stacked bars. One that its piece can hold stands in the middle of it; one of
 * a thinner piece goes beside the bar, in the piece's colour, apart from the numbers of the other thin pieces there. A
 * number that finds no room beside the bar either is left out and reported (diagram-node-shrink), never written over
 * another one. Painter and native chart take the places from here (R8). Inches. Pure logic (R2).
 */
import { estTextWidth, type Box } from "./draw-target";
import { cross, inked, type PlacedValue } from "./xychart-labels";

interface Fill { color: string; dim?: boolean }
export interface StackPiece { si: number; ci: number; rect: Box; paint: Fill; text: string }
export interface Unwritten { si: number; ci: number; text: string }

/** Part of the text's height that digits need of a piece: they have no descenders. */
const DIGITS = 0.9;
/** Between the bar and a number beside it, and between two such numbers. */
const GAP = 0.03;
/** The least from a sideways bar to the number over it, where the next bar leaves no more. */
const LEAST = 0.01;

/** A number itself: its width, and the height of its digits. */
export function digits(v: PlacedValue): Box {
  const [box, h] = [inked(v), (v.pt * DIGITS) / 72];
  return { ...box, y: v.y + (v.h - h) / 2, h };
}

/** `at` moved apart to at least the `sizes` given, each group around its own middle, inside `lo`..`hi`. */
function apart(at: readonly number[], sizes: readonly number[], lo: number, hi: number): number[] {
  const groups = at.map((c, i) => ({ items: [i], size: sizes[i], mid: c }));
  const kept = (g: { size: number; mid: number }) => Math.max(lo + g.size / 2, Math.min(hi - g.size / 2, g.mid));
  for (let i = 0; i + 1 < groups.length;) {
    const [a, b] = [groups[i], groups[i + 1]];
    if (kept(b) - kept(a) >= (a.size + b.size) / 2 - 1e-9) { i++; continue; }
    const items = [...a.items, ...b.items];
    groups.splice(i, 2, { items, size: a.size + b.size, mid: items.reduce((n, k) => n + at[k], 0) / items.length });
    i = Math.max(0, i - 1);
  }
  const out: number[] = [];
  for (const g of groups) {
    let from = kept(g) - g.size / 2;
    for (const k of g.items) { out[k] = from + sizes[k] / 2; from += sizes[k]; }
  }
  return out;
}

export function stackedValues(pieces: readonly StackPiece[], o: { sideways: boolean; plot: { lo: number; hi: number }; frame: { lo: number; hi: number }; pt: number; h: number; others: readonly PlacedValue[] }): { values: PlacedValue[]; unwritten: Unwritten[] } {
  const { sideways, pt, h } = o;
  const above = (pt * DIGITS) / 72 / 2; // from a sideways bar's edge to the middle of a number beside it
  const width = (t: string) => estTextWidth(t, pt) / 72;
  const holds = ({ rect, text }: StackPiece) => (sideways ? rect.w >= width(text) + 0.04 : rect.h * 72 >= pt * DIGITS);
  const values: PlacedValue[] = pieces.filter(holds).map(({ si, ci, rect, paint, text }) => {
    const w = Math.max(rect.w, 0.7);
    return { x: rect.x + rect.w / 2 - w / 2, y: rect.y + rect.h / 2 - h / 2, w, h, text, pt, align: "center", on: paint, piece: { si, ci } };
  });
  const unwritten: Unwritten[] = [];
  const thin = pieces.filter((p) => !holds(p));
  for (const ci of [...new Set(thin.map((p) => p.ci))].sort((a, b) => a - b)) {
    const mid = (p: StackPiece) => (sideways ? p.rect.x + p.rect.w / 2 : p.rect.y + p.rect.h / 2);
    const own = thin.filter((p) => p.ci === ci).sort((a, b) => mid(a) - mid(b));
    const sizes = own.map((p) => (sideways ? width(p.text) + 2 * GAP : (pt * 1.1) / 72));
    const places = apart(own.map(mid), sizes, o.plot.lo, o.plot.hi);
    own.forEach((p, i) => {
      const { rect, si, text, paint } = p;
      const w = width(text) + 0.02;
      const beside = (after: boolean, gap = GAP): PlacedValue => ({
        ...(sideways
          ? { x: places[i] - w / 2, y: (after ? rect.y + rect.h + above + gap : rect.y - above - gap) - h / 2, align: "center" as const }
          : { x: after ? rect.x + rect.w + GAP : rect.x - GAP - w, y: places[i] - h / 2, align: after ? "left" as const : "right" as const }),
        w, h, text, pt, says: paint, piece: { si, ci }, aside: true, beside: { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 },
      });
      const free = (v: PlacedValue) => {
        const box = digits(v);
        const [from, to] = sideways ? [box.y, box.y + box.h] : [box.x, box.x + box.w];
        // its own bar's other thin numbers are apart already
        return from >= o.frame.lo && to <= o.frame.hi && !pieces.some((q) => cross(box, q.rect))
          && ![...o.others, ...values.filter((q) => !(q.aside && q.piece?.ci === ci))].some((q) => cross(box, digits(q)));
      };
      const place = (sideways ? [beside(false), beside(false, LEAST), beside(true), beside(true, LEAST)] : [beside(true), beside(false)]).find(free);
      if (place) values.push(place);
      else unwritten.push({ si, ci, text });
    });
  }
  return { values, unwritten };
}
