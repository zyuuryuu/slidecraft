/**
 * edge-label-fans.ts — the labels of the branches that leave one box (「はい」/「いいえ」), and the part of a line that
 * is its own.
 *
 * Branches leave a decision on one common stem. A label beside the stem, or one label above its branch and the next
 * below it, does not say which branch it means. So a label only stands beside the part of its line that no other line
 * runs on, and the labels of a figure's branches all stand in the same place on their branches when that place is free.
 *
 * Pure (R2).
 */
import type { ConnectionPoint } from "./layout-engine";
import type { Box } from "./draw-target";

export type Segment = readonly [ConnectionPoint, ConnectionPoint];
export interface Run { p: ConnectionPoint; q: ConnectionPoint; len: number }

const EPS = 1e-6;
/** A run shorter than this is no place for a label (inches). */
const MIN_RUN = 0.03;

const same = (a: ConnectionPoint, b: ConnectionPoint): boolean => Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS;
const runOf = (p: ConnectionPoint, q: ConnectionPoint): Run => ({ p, q, len: Math.hypot(q.x - p.x, q.y - p.y) });

/** The parts of [p, q] that no line of `others` runs along. */
function free({ p, q, len }: Run, others: readonly Segment[]): Run[] {
  const u = { x: (q.x - p.x) / len, y: (q.y - p.y) / len };
  const along = (c: ConnectionPoint): number => (c.x - p.x) * u.x + (c.y - p.y) * u.y;
  const off = (c: ConnectionPoint): number => Math.abs((c.x - p.x) * u.y - (c.y - p.y) * u.x);
  let parts: [number, number][] = [[0, len]];
  for (const [a, b] of others) {
    if (off(a) > EPS || off(b) > EPS) continue;
    const [lo, hi] = [Math.min(along(a), along(b)), Math.max(along(a), along(b))];
    parts = parts.flatMap(([s, t]): [number, number][] => (hi <= s + EPS || lo >= t - EPS ? [[s, t]] : [[s, lo], [hi, t]]));
    parts = parts.filter(([s, t]) => t - s > EPS);
  }
  const at = (d: number): ConnectionPoint => ({ x: p.x + u.x * d, y: p.y + u.y * d });
  return parts.map(([s, t]) => (s === 0 && t === len ? { p, q, len } : runOf(at(s), at(t))));
}

/** The runs of a line, from its start to its end, without what it shares with other lines; a line that shares its whole
 *  length keeps it. `lines` holds every segment drawn, this line's own included. */
export function ownRuns(points: readonly ConnectionPoint[], lines: readonly Segment[]): Run[] {
  const whole = points.slice(1).map((q, i) => runOf(points[i], q)).filter((r) => r.len > EPS);
  const own = whole.flatMap((r) => {
    const self = lines.findIndex(([a, b]) => same(a, r.p) && same(b, r.q));
    return free(r, lines.filter((_, i) => i !== self));
  }).filter((r) => r.len > MIN_RUN);
  return own.length > 0 ? own : whole;
}

export interface Branch { runs: readonly Run[]; w: number; h: number; gap: number }

/** One place on a branch: beside the last run, the arrow into its own box, or else beside the sideways run (on the side
 *  it comes from, or goes to). */
type Spot = { on: "across"; side: "source" | "target" } | { on: "last"; side: "plain" | "outer" | "other"; at: number };
const SPOTS: readonly Spot[] = [
  ...([0.5, 0.35, 0.65] as const).flatMap((at): Spot[] => [{ on: "last", side: "plain", at }, { on: "last", side: "outer", at }, { on: "last", side: "other", at }]),
  { on: "last", side: "outer", at: 0 },
  { on: "across", side: "source" },
  { on: "across", side: "target" },
];

function boxAt(b: Branch, fan: readonly Branch[], spot: Spot): Box | undefined {
  const last = b.runs[b.runs.length - 1];
  const d = { x: (last.q.x - last.p.x) / last.len, y: (last.q.y - last.p.y) / last.len }; // the way the line arrives
  const beside = (r: Run, at: number, n: ConnectionPoint): Box => {
    const reach = (Math.abs(n.x) * b.w + Math.abs(n.y) * b.h) / 2 + b.gap;
    return { x: r.p.x + (r.q.x - r.p.x) * at + n.x * reach - b.w / 2, y: r.p.y + (r.q.y - r.p.y) * at + n.y * reach - b.h / 2, w: b.w, h: b.h };
  };
  if (spot.on === "across") {
    const run = b.runs.find((r) => Math.abs((r.q.x - r.p.x) * d.x + (r.q.y - r.p.y) * d.y) < EPS);
    const s = spot.side === "source" ? -1 : 1;
    return run && beside(run, 0.5, { x: d.x * s, y: d.y * s });
  }
  // the plain side is above a horizontal run and right of a vertical one
  const plain = Math.abs(d.x) > Math.abs(d.y) ? { x: d.y, y: -Math.abs(d.x) } : { x: Math.abs(d.y), y: -d.x };
  const ends = fan.map(({ runs }) => runs[runs.length - 1].q);
  const mean = ends.reduce((sum, e) => sum + e.x * plain.x + e.y * plain.y, 0) / ends.length;
  const outward = last.q.x * plain.x + last.q.y * plain.y >= mean - EPS ? 1 : -1;
  const s = spot.side === "plain" ? 1 : spot.side === "other" ? -1 : outward;
  return beside(last, spot.at, { x: plain.x * s, y: plain.y * s });
}

/** The labels of several fans in the same place on every branch; undefined when no place is free for all of them.
 *  `isFree` = does the box cover nothing, the boxes placed before it included? */
export function alikeOnBranches(fans: readonly (readonly Branch[])[], isFree: (box: Box, placed: readonly Box[]) => boolean): Box[][] | undefined {
  for (const spot of SPOTS) {
    const placed: Box[] = [];
    const boxes = fans.map((fan) => fan.map((b) => {
      const box = boxAt(b, fan, spot);
      if (!box || !isFree(box, placed)) return undefined;
      placed.push(box);
      return box;
    }));
    if (placed.length === fans.reduce((n, f) => n + f.length, 0)) return boxes as Box[][];
  }
  return undefined;
}
