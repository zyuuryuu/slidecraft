/**
 * moved-lines.ts — the connectors of boxes that were moved by hand (`override`, #1332).
 *
 * The layout and the router take the side a line leaves a box from the flow: in a figure that runs across the slide
 * always left or right. Two boxes the author has put one above the other are then joined through their own names. A line
 * that runs through one of its own two boxes is drawn anew between the sides that face each other. In a nested figure
 * so is one that goes around in a lane although nothing is in the way any more. Every other line stays, and so does every
 * figure without a moved box.
 *
 * Pure (R2).
 */
import type { DiagramSpec } from "./schema";
import type { ConnectionPoint, NodePosition } from "./layout-graph";
import type { PlannedLine } from "./diagram-lines";
import type { Box } from "./draw-target";

const EPS = 1e-6;
/** There and back between two boxes stand this share of the side they face each other with apart. */
const PAIR_SHARE = 0.3;

const inside = (p: ConnectionPoint, q: ConnectionPoint, b: Box): boolean =>
  Math.max(p.x, q.x) > b.x + EPS && Math.min(p.x, q.x) < b.x + b.w - EPS && Math.max(p.y, q.y) > b.y + EPS && Math.min(p.y, q.y) < b.y + b.h - EPS;
/** Does the line (right angles) run through the box? */
const runsThrough = (points: readonly ConnectionPoint[], b: Box): boolean => points.slice(1).some((q, i) => inside(points[i], q, b));

/** Does the line leave the area the two boxes span? */
const goesAround = (points: readonly ConnectionPoint[], a: Box, b: Box): boolean =>
  points.some((p) => p.x < Math.min(a.x, b.x) - EPS || p.y < Math.min(a.y, b.y) - EPS || p.x > Math.max(a.x + a.w, b.x + b.w) + EPS || p.y > Math.max(a.y + a.h, b.y + b.h) + EPS);

/** The line between the sides of two boxes that face each other: straight where they stand side by side or one above the
 *  other, else with a bend halfway, along the flow first. `shift` moves it sideways, as a share of the facing side.
 *  Undefined when the boxes overlap. */
function facing(a: Box, b: Box, flat: boolean, shift: number): ConnectionPoint[] | undefined {
  const along = (x: boolean): ConnectionPoint[] | undefined => {
    const [a0, a1, b0, b1] = x ? [a.x, a.x + a.w, b.x, b.x + b.w] : [a.y, a.y + a.h, b.y, b.y + b.h];
    if (a1 > b0 + EPS && b1 > a0 + EPS) return undefined; // no gap this way
    const [s0, s1, t0, t1] = x ? [a.y, a.y + a.h, b.y, b.y + b.h] : [a.x, a.x + a.w, b.x, b.x + b.w];
    const [from, to] = a1 <= b0 + EPS ? [a1, b0] : [a0, b1];
    const point = (m: number, c: number): ConnectionPoint => (x ? { x: m, y: c } : { x: c, y: m });
    const [lo, hi] = [Math.max(s0, t0), Math.min(s1, t1)];
    if (hi - lo > EPS) {
      const c = (lo + hi) / 2 + shift * (hi - lo);
      return [point(from, c), point(to, c)];
    }
    const [c, d, turn] = [(s0 + s1) / 2 + shift * (s1 - s0), (t0 + t1) / 2 + shift * (t1 - t0), (from + to) / 2];
    return [point(from, c), point(turn, c), point(turn, d), point(to, d)];
  };
  return along(flat) ?? along(!flat);
}

export function linesOfMovedBoxes(spec: DiagramSpec, positions: readonly NodePosition[], lines: readonly PlannedLine[], nested: boolean): PlannedLine[] {
  const moved = new Set(spec.nodes.filter((n) => n.override).map((n) => n.id));
  if (moved.size === 0) return [...lines];
  const at = new Map(positions.map((p) => [p.nodeId, p]));
  const pairs = new Set(spec.edges.map((e) => `${e.from}->${e.to}`));
  const frames = new Set(spec.groups.map((g) => g.id));
  const flat = spec.direction === "LR" || spec.direction === "RL";
  return lines.map((line) => {
    const { from, to } = line.edge;
    const [a, b] = [at.get(from), at.get(to)];
    if (!a || !b || from === to || frames.has(from) || frames.has(to) || !(moved.has(from) || moved.has(to))) return line;
    const through = runsThrough(line.points, a) || runsThrough(line.points, b);
    if (!through && !(nested && goesAround(line.points, a, b))) return line;
    const shift = pairs.has(`${to}->${from}`) ? (from < to ? -1 : 1) * (PAIR_SHARE / 2) : 0;
    const points = facing(a, b, flat, shift);
    if (!points) return line;
    const free = positions.every((p) => p === a || p === b || frames.has(p.nodeId) || !runsThrough(points, p));
    return through || free ? { ...line, points } : line;
  });
}
