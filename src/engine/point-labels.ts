/**
 * point-labels.ts — where the name of a plotted point is written: right of it, left, above or below, the first side
 * that hits nothing (dots, names already written, lines, headings), else the one that hits least. The scatter chart and
 * the quadrant chart share this one judgment (R8). Pure (R2).
 */
import type { Box } from "./draw-target";

/** The side of the dot, as DrawingML's `dLblPos` names it. */
export type LabelSide = "r" | "l" | "t" | "b";
export interface PointLabel { side: LabelSide; box: Box }

/** How a name is aligned in its box, so that it stays next to the dot. */
export const LABEL_ALIGN = { r: "left", l: "right", t: "center", b: "center" } as const;

/** `home`: the part of the frame the name belongs to ("around" only): outside it, it would say something else. */
export interface LabelledPoint { x: number; y: number; r: number; label?: { w: number; h: number }; home?: Box }

const DOT_GAP = 0.04;

export const overlapArea = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * @param points the dots (centre and radius) with the size of each name (inches); no `label` = no name.
 * @param taken what else a name must not cover.
 * @param frame a name stays inside it when it can.
 * @param corners also try beside the dot and higher or lower (the chart PowerPoint draws itself knows only four sides);
 *    "around": anywhere around the dot, and names already written move once more when that frees one.
 */
export function placePointLabels(points: readonly LabelledPoint[], taken: readonly Box[], frame: Box, corners: boolean | "around" = false): (PointLabel | undefined)[] {
  if (corners === "around") return placeAround(points, taken, frame);
  const hit: Box[] = [...points.map((p) => ({ x: p.x - p.r, y: p.y - p.r, w: 2 * p.r, h: 2 * p.r })), ...taken];
  return points.map((p) => {
    if (!p.label) return undefined;
    const { w, h } = p.label;
    const gap = p.r + DOT_GAP;
    const box = (side: LabelSide, x: number, y: number): PointLabel => ({ side, box: { x, y, w, h } });
    const [right, left, mid, above, below] = [p.x + gap, p.x - gap - w, p.y - h / 2, p.y - gap - h, p.y + gap];
    const all = [box("r", right, mid), box("l", left, mid), box("t", p.x - w / 2, above), box("b", p.x - w / 2, below),
      ...(corners ? [box("r", right - p.r, below), box("r", right - p.r, above), box("l", left + p.r, below), box("l", left + p.r, above)] : [])];
    const cost = (b: Box) => hit.reduce((sum, o) => sum + overlapArea(b, o), 0) + 4 * (b.w * b.h - overlapArea(b, frame));
    const best = all.reduce((top, c) => (cost(c.box) < cost(top.box) - 1e-6 ? c : top));
    hit.push(best.box);
    return best;
  });
}

/** `at` moved so that `size` lies in the stretch from `from`; a name that is too long starts there. */
const within = (at: number, size: number, from: number, room: number): number => (room === Infinity ? at : Math.max(from, Math.min(from + room - size, at)));
const STEPS = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1, -1];
/** A name this close (inches) to the dot of another point could be taken for its name; that weighs this share of lying on it. */
const CLOSE = 0.08;
const NEAR = 0.1;
const FAR = 2.5; // how much further out than DOT_GAP a name may stand, in line heights

/** Every name at its best place anywhere around its dot, given the others; repeated while a name can still move to a
 *  freer place. Large circles leave few places, so the order of the points must not decide. */
function placeAround(points: readonly LabelledPoint[], taken: readonly Box[], frame: Box): (PointLabel | undefined)[] {
  const fixed: Box[] = [...points.map((p) => ({ x: p.x - p.r, y: p.y - p.r, w: 2 * p.r, h: 2 * p.r })), ...taken];
  const choices = points.map((p, i) => {
    if (!p.label) return [];
    const others = fixed.slice(0, points.length).filter((_, j) => j !== i);
    const { w, h } = p.label;
    const home = p.home ?? { x: -Infinity, y: -Infinity, w: Infinity, h: Infinity };
    return [0, 0.5, 1, 1.75, FAR].flatMap((out) => STEPS.flatMap((s) => {
      const gap = p.r + DOT_GAP + out * h;
      const [across, down] = [p.x - w / 2 + s * (w / 2 + p.r), p.y - h / 2 + s * (h / 2 + p.r)];
      const off = Math.abs(s) * 0.5 + out; // the plain sides first
      return ([["r", p.x + gap, down, 0], ["l", p.x - gap - w, down, 0.1], ["t", across, p.y - gap - h, 0.2], ["b", across, p.y + gap, 0.3]] as const)
        .map(([side, x, y, rank]) => ({ side, box: { x: within(x, w, home.x, home.w), y: within(y, h, home.y, home.h), w, h }, off: off + rank }));
    })).map((c) => ({ ...c, cost: fixed.reduce((sum, o) => sum + overlapArea(c.box, o), 0) + 4 * (w * h - overlapArea(c.box, p.home ?? frame)) + NEAR * others.reduce((sum, o) => sum + overlapArea({ x: c.box.x - CLOSE, y: c.box.y - CLOSE, w: w + 2 * CLOSE, h: h + 2 * CLOSE }, o), 0) + c.off * 1e-4 }));
  });
  const at = choices.map((c): (typeof c)[number] | undefined => c.length ? c.reduce((a, b) => (b.cost < a.cost ? b : a)) : undefined);
  for (let round = 0, moved = true; moved && round < 8; round++) {
    moved = false;
    at.forEach((now, i) => {
      if (!now) return;
      const cost = (c: typeof now) => c.cost + at.reduce((sum, o, j) => (o && j !== i ? sum + overlapArea(c.box, o.box) : sum), 0);
      const best = choices[i].reduce((a, b) => (cost(b) < cost(a) - 1e-9 ? b : a), now);
      if (best !== now) [at[i], moved] = [best, true];
    });
  }
  return at.map((c) => c && { side: c.side, box: c.box });
}
