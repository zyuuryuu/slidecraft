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

const DOT_GAP = 0.04;

export const overlapArea = (a: Box, b: Box): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * @param points the dots (centre and radius) with the size of each name (inches); no `label` = no name.
 * @param taken what else a name must not cover.
 * @param frame a name stays inside it when it can.
 * @param corners also try beside the dot and higher or lower (the chart PowerPoint draws itself knows only four sides).
 */
export function placePointLabels(points: readonly { x: number; y: number; r: number; label?: { w: number; h: number } }[], taken: readonly Box[], frame: Box, corners = false): (PointLabel | undefined)[] {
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
