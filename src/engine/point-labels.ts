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

/** `home`: the part of the frame the name belongs to (not for the four plain sides): outside it, it would say something else. */
export interface LabelledPoint { x: number; y: number; r: number; label?: { w: number; h: number }; home?: Box }

const DOT_GAP = 0.04;

export const overlapArea = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * @param points the dots (centre and radius) with the size of each name (inches); no `label` = no name.
 * @param taken what else a name must not cover.
 * @param frame a name stays inside it when it can.
 * @param corners also try beside the dot and higher or lower (the chart PowerPoint draws itself knows only four sides);
 *    "around": anywhere around the dot, and names already written move once more when that frees one. With `corners`,
 *    points that have a `home` are placed that way too as soon as one of the eight places covers something or
 *    leaves open which dot is meant.
 */
export function placePointLabels(points: readonly LabelledPoint[], taken: readonly Box[], frame: Box, corners: boolean | "around" = false): (PointLabel | undefined)[] {
  if (corners === "around") return placeAround(points, taken, frame);
  const hit: Box[] = [...points.map((p) => ({ x: p.x - p.r, y: p.y - p.r, w: 2 * p.r, h: 2 * p.r })), ...taken];
  let crowded = false;
  const plain = points.map((p) => {
    if (!p.label) return undefined;
    const { w, h } = p.label;
    const gap = p.r + DOT_GAP;
    const box = (side: LabelSide, x: number, y: number): PointLabel => ({ side, box: { x, y, w, h } });
    const [right, left, mid, above, below] = [p.x + gap, p.x - gap - w, p.y - h / 2, p.y - gap - h, p.y + gap];
    const all = [box("r", right, mid), box("l", left, mid), box("t", p.x - w / 2, above), box("b", p.x - w / 2, below),
      ...(corners ? [box("r", right - p.r, below), box("r", right - p.r, above), box("l", left + p.r, below), box("l", left + p.r, above)] : [])];
    const cost = (b: Box) => hit.reduce((sum, o) => sum + overlapArea(b, o), 0) + 4 * (b.w * b.h - overlapArea(b, (corners && p.home) || frame));
    const best = all.reduce((top, c) => (cost(c.box) < cost(top.box) - 1e-6 ? c : top));
    if (p.home && (cost(best.box) > 1e-6 || unclear(best.box, p, points.filter((o) => o !== p)) > 0)) crowded = true;
    hit.push(best.box);
    return best;
  });
  return corners && crowded ? placeAround(points, taken, frame) : plain;
}

/** `at` moved so that `size` lies in the stretch from `from`; a name that is too long starts there. */
const within = (at: number, size: number, from: number, room: number): number => (room === Infinity ? at : Math.max(from, Math.min(from + room - size, at)));
const STEPS = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75, 1, -1];
/** A name must lie clearly nearer to its own dot than to any other: this many times as near, and by this much (inches). */
const NEARER = { times: 1.5, by: 0.05 };
const UNCLEAR = 0.05; // what an inch short of that weighs; any overlap weighs more (HIT)
const HIT = 0.05;
const FAR = 2.5; // how much further out than DOT_GAP a name may stand, in line heights

const covered = (a: Box, b: Box): number => { const area = overlapArea(a, b); return area > 1e-9 ? area + HIT : 0; };
type Dot = Pick<LabelledPoint, "x" | "y" | "r">;
/** From the edge of a dot to a box (inches). */
export const dotDistance = (b: Box, p: Dot): number =>
  Math.max(0, Math.hypot(Math.max(b.x - p.x, 0, p.x - b.x - b.w), Math.max(b.y - p.y, 0, p.y - b.y - b.h)) - p.r);
/** How far (inches) a name is from being clearly nearer to its own dot than to the others. */
export const unclear = (b: Box, own: Dot, others: readonly Dot[]): number =>
  Math.max(0, NEARER.times * dotDistance(b, own) + NEARER.by - Math.min(Infinity, ...others.map((o) => dotDistance(b, o))));

/** Every name at its best place anywhere around its dot, given the others; repeated while a name can still move to a
 *  freer place. Large circles leave few places, so the order of the points must not decide. */
function placeAround(points: readonly LabelledPoint[], taken: readonly Box[], frame: Box): (PointLabel | undefined)[] {
  const fixed: Box[] = [...points.map((p) => ({ x: p.x - p.r, y: p.y - p.r, w: 2 * p.r, h: 2 * p.r })), ...taken];
  const choices = points.map((p, i) => {
    if (!p.label) return [];
    const others = points.filter((_, j) => j !== i);
    const { w, h } = p.label;
    const home = p.home ?? { x: -Infinity, y: -Infinity, w: Infinity, h: Infinity };
    return [0, 0.5, 1, 1.75, FAR].flatMap((out) => STEPS.flatMap((s) => {
      const gap = p.r + DOT_GAP + out * h;
      const [across, down] = [p.x - w / 2 + s * (w / 2 + p.r), p.y - h / 2 + s * (h / 2 + p.r)];
      const off = Math.abs(s) * 0.5 + out; // the plain sides first
      return ([["r", p.x + gap, down, 0], ["l", p.x - gap - w, down, 0.1], ["t", across, p.y - gap - h, 0.2], ["b", across, p.y + gap, 0.3]] as const)
        .map(([side, x, y, rank]) => ({ side, box: { x: within(x, w, home.x, home.w), y: within(y, h, home.y, home.h), w, h }, off: off + rank }));
    })).map((c) => {
      const hit = fixed.reduce((sum, o) => sum + covered(c.box, o), 0) + 4 * (w * h - overlapArea(c.box, p.home ?? frame));
      const tight = 0.5 * Math.max(0, 1 - dotDistance(c.box, p) / DOT_GAP); // pushed against its own dot by the edge of its home
      return { ...c, cost: hit + (c.off + tight) * 1e-4 + (hit < HIT ? UNCLEAR * unclear(c.box, p, others) : UNCLEAR) };
    }).sort((a, b) => a.cost - b.cost);
  });
  const at = choices.map((c): (typeof c)[number] | undefined => c[0]);
  for (let round = 0, moved = true; moved && round < 8; round++) {
    moved = false;
    at.forEach((now, i) => {
      if (!now) return;
      const cost = (c: typeof now) => c.cost + at.reduce((sum, o, j) => (o && j !== i ? sum + covered(c.box, o.box) : sum), 0);
      let [best, least] = [now, cost(now)];
      for (const c of choices[i]) {
        if (c.cost >= least - 1e-9) break; // the rest costs more even without the other names
        const own = cost(c);
        if (own < least - 1e-9) [best, least] = [c, own];
      }
      if (best !== now) [at[i], moved] = [best, true];
    });
  }
  return at.map((c) => c && { side: c.side, box: c.box });
}
