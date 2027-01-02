/**
 * level-routes.ts — the connectors of ONE level of a nested diagram (#268): the lines between the boxes that stand
 * directly inside the same frame, or directly on the slide.
 *
 * Everything here is in flow coordinates: `m` runs along the flow, `c` across it, whatever the diagram's direction
 * (nested-layout maps them to the slide). Lines between neighbouring rows run in the gap between them, there and back
 * side by side; a line that would cross a box in between goes around in a lane beside the rows. The same function tells
 * the layout how much room the lanes take and draws the lines afterwards, so the two cannot disagree (R8).
 *
 * Pure (R2).
 */
import type { Direction } from "./schema";
import type { ConnectionPoint } from "./layout-graph";
import type { Box } from "./draw-target";

/** A box in flow coordinates. */
export interface FlowBox { m: number; c: number; ml: number; cl: number }
export interface FlowPoint { m: number; c: number }

/** Between the slide and flow coordinates. */
export function flowAxes(direction: Direction): { box: (b: Box) => FlowBox; point: (p: FlowPoint) => ConnectionPoint } {
  const across = direction === "LR" || direction === "RL";
  const backwards = direction === "BT" || direction === "RL";
  return {
    box: ({ x, y, w, h }) => {
      const [m, c, ml, cl] = across ? [x, y, w, h] : [y, x, h, w];
      return { m: backwards ? -m - ml : m, c, ml, cl };
    },
    point: ({ m, c }) => {
      const along = backwards ? -m : m;
      return across ? { x: along, y: c } : { x: c, y: along };
    },
  };
}

export interface LevelEdge {
  /** The two ends as written: a node, or a frame. */
  from: string;
  to: string;
  /** The boxes of this level that hold the ends (the end itself when it stands on this level). */
  fromItem: string;
  toItem: string;
  /** Room its label takes across the flow, beside a lane (0 = no label). */
  labelRoom: number;
  /** A port the user has moved, as a share of the box (-0.5..0.5). */
  srcPort?: number;
  tgtPort?: number;
}

export interface Level {
  /** The boxes of this level, row by row along the flow. */
  rows: readonly (readonly string[])[];
  edges: readonly LevelEdge[];
}

/** What the router has to know about the diagram around the level. */
export interface Surroundings {
  /** Every box placed so far, the ones inside the level's frames included. */
  boxes: ReadonlyMap<string, FlowBox>;
  /** Does `outer` hold `inner` (or is it the same box)? */
  holds: (outer: string, inner: string) => boolean;
  /** Shapes whose lines can only start in the middle of a side (diamond, circle, dot). */
  pointed: (id: string) => boolean;
  /** 1 inch of the unscaled layout. */
  unit: number;
  /** What else the lanes go around: the outlines of groups. */
  beside?: readonly FlowBox[];
}

const LANE_GAP = 0.25; // from the boxes to the first lane, and between lanes
const LOOP = 0.24; // how far a line from a box to itself reaches out
const PORT_SPREAD = 0.27; // the outermost ports, as a share of the box
const CORNER = 0.12; // a line keeps this share of the side free at each corner
const SMALL_JOG = 0.35; // a sideways step this small is straightened
const EPS = 1e-6;

const mid = (b: FlowBox): FlowPoint => ({ m: b.m + b.ml / 2, c: b.c + b.cl / 2 });
const end = (b: FlowBox): FlowPoint => ({ m: b.m + b.ml, c: b.c + b.cl });

/** How far a box's line to itself reaches out of it, its label included. */
export const loopRoom = (e: Pick<LevelEdge, "labelRoom">): number => LOOP + (e.labelRoom > 0 ? 0.08 + e.labelRoom : 0);

export function routeLevel(level: Level, { boxes, holds, pointed, unit, beside = [] }: Surroundings): { points: FlowPoint[][]; from: number; to: number } {
  const box = (id: string): FlowBox => boxes.get(id)!;
  const rowOf = new Map(level.rows.flatMap((ids, r) => ids.map((id): [string, number] => [id, r])));
  const extent = level.rows.map((ids) => ({ from: Math.min(...ids.map((id) => box(id).m)), to: Math.max(...ids.map((id) => end(box(id)).m)) }));
  const all = [...level.rows.flat().map(box), ...beside];
  const side = { from: Math.min(...all.map((b) => b.c)), to: Math.max(...all.map((b) => end(b).c)) };
  let { from: reachFrom, to: reachTo } = side;
  const points: FlowPoint[][] = level.edges.map(() => []);

  const row = (item: string): number => rowOf.get(item) ?? 0;
  /** The gap after row r. */
  const gapAfter = (r: number) => ({ from: extent[r].to, to: extent[r + 1].from });

  /** Is the straight run between two points free of every box but the ones that hold `ends`? */
  const clear = (p: FlowPoint, q: FlowPoint, ends: readonly string[]): boolean => {
    const [m0, m1] = [Math.min(p.m, q.m) + EPS, Math.max(p.m, q.m) - EPS];
    const [c0, c1] = [Math.min(p.c, q.c) - EPS, Math.max(p.c, q.c) + EPS];
    return ![...boxes].some(([id, b]) => !ends.some((e) => holds(id, e) || holds(e, id))
      && b.m < m1 && end(b).m > m0 && b.c < c1 && end(b).c > c0);
  };

  /** Between two boxes side by side in one row (beside each other in every level `treeOf` builds): straight from side to
   *  side, several lines spread; with a bend where a box was moved by hand. */
  function sideways(i: number): FlowPoint[] {
    const e = level.edges[i];
    const same = level.edges.flatMap((o, k) => ((o.from === e.from && o.to === e.to) || (o.from === e.to && o.to === e.from) ? [k] : []));
    const [a, b] = [box(e.from), box(e.to)];
    const shift = pointed(e.from) || pointed(e.to) ? 0 : (same.indexOf(i) - (same.length - 1) / 2) * Math.min(0.4 * unit, (Math.min(a.ml, b.ml) * 0.6) / same.length);
    const [ma, mb] = [mid(a).m + shift, mid(b).m + shift];
    const [ca, cb] = a.c <= b.c ? [end(a).c, b.c] : [a.c, end(b).c];
    const turn = (ca + cb) / 2;
    return Math.abs(ma - mb) < EPS ? [{ m: ma, c: ca }, { m: mb, c: cb }] : [{ m: ma, c: ca }, { m: ma, c: turn }, { m: mb, c: turn }, { m: mb, c: cb }];
  }

  const near: number[] = []; // edges in the gap between two rows, or straight past the rows in between
  const around: number[] = []; // edges that go around in a lane
  level.edges.forEach((e, i) => {
    if (e.fromItem === e.toItem) {
      points[i] = e.from === e.to ? loop(e) : inOut(e);
      return;
    }
    if (row(e.fromItem) === row(e.toItem)) {
      points[i] = sideways(i);
      return;
    }
    const [a, b] = [mid(box(e.from)), mid(box(e.to))];
    if (Math.abs(row(e.fromItem) - row(e.toItem)) === 1) {
      const { from, to } = gapAfter(Math.min(row(e.fromItem), row(e.toItem)));
      const turn = (from + to) / 2;
      const free = clear(a, { m: turn, c: a.c }, [e.from]) && clear({ m: turn, c: b.c }, b, [e.to]);
      // There and back need two places on a side; a shape with a point has one.
      const back = row(e.fromItem) > row(e.toItem) && (pointed(e.from) || pointed(e.to));
      (free && !back ? near : around).push(i);
    } else (Math.abs(a.c - b.c) < EPS && clear(a, b, [e.from, e.to]) ? near : around).push(i);
  });

  /** A box's line to itself. */
  function loop(e: LevelEdge): FlowPoint[] {
    const b = box(e.from);
    const out = end(b).c + LOOP * unit;
    const [m0, m1] = [b.m + b.ml * 0.25, b.m + b.ml * 0.75];
    reachTo = Math.max(reachTo, end(b).c + loopRoom(e) * unit);
    return [{ m: m0, c: end(b).c }, { m: m0, c: out }, { m: m1, c: out }, { m: m1, c: end(b).c }];
  }

  /** Between a frame and something inside it: straight from the frame's side. */
  function inOut(e: LevelEdge): FlowPoint[] {
    const outward = holds(e.from, e.to);
    const inner = box(outward ? e.to : e.from);
    const frame = box(outward ? e.from : e.to);
    const pts = [{ m: mid(inner).m, c: frame.c }, { m: mid(inner).m, c: inner.c }];
    return outward ? pts : pts.reverse();
  }

  // ── Lines in the gaps ──
  type End = { edge: number; id: string; other: string; own?: number };
  const faces = new Map<string, End[]>(); // the lines that meet one side of one box
  const faceKey = (id: string, later: boolean) => `${id} ${later ? "end" : "start"}`;
  for (const i of near) {
    const e = level.edges[i];
    const down = row(e.fromItem) < row(e.toItem);
    for (const [id, other, later, own] of [[e.from, e.to, down, e.srcPort], [e.to, e.from, !down, e.tgtPort]] as const) {
      const key = faceKey(id, later);
      faces.set(key, [...(faces.get(key) ?? []), { edge: i, id, other, own }]);
    }
  }
  const portC = new Map<string, number>(); // `${edge} ${id}` → where on the side
  for (const ends of faces.values()) {
    ends.sort((a, b) => mid(box(a.other)).c - mid(box(b.other)).c || a.edge - b.edge);
    // Plain lines that all lead away (or all arrive) share one place and part in the gap, like a tree's.
    const plain = ends.every(({ edge }) => !level.edges[edge].labelRoom);
    const trunk = plain && (ends.every(({ edge, id }) => level.edges[edge].from === id) || ends.every(({ edge, id }) => level.edges[edge].to === id));
    ends.forEach(({ edge, id, own }, k) => {
      const share = own ?? (pointed(id) || trunk || ends.length === 1 ? 0 : -PORT_SPREAD + (2 * PORT_SPREAD * k) / (ends.length - 1));
      portC.set(`${edge} ${id}`, mid(box(id)).c + share * box(id).cl);
    });
  }
  /** One position for both ends where that needs no more than moving along a side. */
  const aligned = (i: number, a: string, b: string, downA: boolean): number | undefined => {
    const [ca, cb] = [portC.get(`${i} ${a}`)!, portC.get(`${i} ${b}`)!];
    const [na, nb] = [faces.get(faceKey(a, downA))!, faces.get(faceKey(b, !downA))!];
    const { srcPort, tgtPort } = level.edges[i];
    if (srcPort !== undefined || tgtPort !== undefined) return Math.abs(ca - cb) < EPS ? ca : undefined;
    const keepA = na.length !== nb.length ? na.length > nb.length : box(a).cl <= box(b).cl;
    const [c, moved, busy] = keepA ? [ca, b, nb] : [cb, a, na];
    const samePair = busy.every((x) => x.other === (keepA ? a : b));
    if (busy.length > 1 && !samePair && Math.abs(ca - cb) > SMALL_JOG * unit) return undefined;
    const t = box(moved);
    if (pointed(moved)) return Math.abs(c - mid(t).c) < EPS ? c : undefined;
    return c >= t.c + CORNER * t.cl && c <= end(t).c - CORNER * t.cl ? c : undefined;
  };
  const steps: { edge: number; gap: number; c0: number; c1: number; from: string; to: string }[] = [];
  for (const i of near) {
    const e = level.edges[i];
    const down = row(e.fromItem) < row(e.toItem);
    const [a, b] = [box(e.from), box(e.to)];
    const [ma, mb] = down ? [end(a).m, b.m] : [a.m, end(b).m];
    const c = aligned(i, e.from, e.to, down);
    const [ca, cb] = c === undefined ? [portC.get(`${i} ${e.from}`)!, portC.get(`${i} ${e.to}`)!] : [c, c];
    points[i] = [{ m: ma, c: ca }, { m: mb, c: cb }];
    if (Math.abs(ca - cb) > EPS) steps.push({ edge: i, gap: Math.min(row(e.fromItem), row(e.toItem)), c0: Math.min(ca, cb), c1: Math.max(ca, cb), from: e.from, to: e.to });
  }
  // Sideways runs in one gap share a track unless they would lie on top of each other.
  for (const gap of new Set(steps.map((s) => s.gap))) {
    const tracks: (typeof steps)[] = [];
    for (const s of steps.filter((x) => x.gap === gap)) {
      const free = tracks.find((t) => t.every((o) => o.from === s.from || o.to === s.to || o.c1 < s.c0 - EPS || o.c0 > s.c1 + EPS));
      if (free) free.push(s);
      else tracks.push([s]);
    }
    const { from, to } = gapAfter(gap);
    tracks.forEach((t, k) => t.forEach(({ edge }) => {
      const m = from + ((to - from) * (k + 1)) / (tracks.length + 1);
      const [p, q] = points[edge];
      points[edge] = [p, { m, c: p.c }, { m, c: q.c }, q];
    }));
  }

  // ── Lines in the lanes ──
  const span = (i: number) => Math.abs(row(level.edges[i].fromItem) - row(level.edges[i].toItem));
  around.sort((a, b) => span(a) - span(b));
  const wayOut = (id: string, far: boolean, ends: readonly string[]): boolean =>
    clear(mid(box(id)), { m: mid(box(id)).m, c: far ? side.to : side.from }, ends);
  const planned = around.map((i) => {
    const e = level.edges[i];
    const free = (far: boolean) => ({ a: wayOut(e.from, far, [e.from]), b: wayOut(e.to, far, [e.to]) });
    const [right, left] = [free(true), free(false)];
    // the nearer side, when both are open
    const out = (id: string) => ({ far: side.to - end(box(id)).c, near: box(id).c - side.from });
    const nearer = Math.max(out(e.from).far, out(e.to).far) <= Math.max(out(e.from).near, out(e.to).near) + EPS;
    const far = left.a && left.b && right.a && right.b ? nearer : !(left.a && left.b);
    return { i, e, far, free: far ? right : left };
  });
  // The lines that leave one side of one box, in the order of their places on it: the ones to earlier rows first, the
  // inner lane outermost on both halves, so that none crosses another (#1360).
  const leaving = new Map<string, { back: number[]; on: number[] }>();
  const sideKey = (id: string, far: boolean) => `${id} ${far}`;
  for (const { i, e, far, free } of planned) {
    const down = row(e.fromItem) < row(e.toItem);
    for (const [id, isFree, towardsEnd] of [[e.from, free.a, down], [e.to, free.b, !down]] as const) {
      if (!isFree) continue;
      const ends = leaving.get(sideKey(id, far)) ?? { back: [], on: [] };
      if (towardsEnd) ends.on.unshift(i);
      else ends.back.push(i);
      leaving.set(sideKey(id, far), ends);
    }
  }
  const lane = { near: side.from, far: Math.max(side.to, reachTo) };
  for (const { i, e, far, free } of planned) {
    const room = e.labelRoom > 0 ? (e.labelRoom + 0.08) * unit : 0;
    // A label stands on the outer side of a lane beyond the rows, on the inner side of one before them.
    const c = far ? lane.far + LANE_GAP * unit : lane.near - LANE_GAP * unit - room;
    if (far) lane.far = c + room;
    else lane.near = c;
    const down = row(e.fromItem) < row(e.toItem);
    const leave = (id: string, item: string, isFree: boolean, towardsEnd: boolean): FlowPoint[] => {
      const b = box(id);
      if (isFree) {
        const { back, on } = leaving.get(sideKey(id, far))!;
        const n = back.length + on.length;
        const k = [...back, ...on].indexOf(i);
        const m = mid(b).m + (pointed(id) ? 0 : (k - (n - 1) / 2) * Math.min(0.4 * unit, (b.ml * 0.6) / n));
        return [{ m, c: far ? end(b).c : b.c }, { m, c }];
      }
      const gap = gapAfter(towardsEnd ? row(item) : row(item) - 1);
      const m = gap.from + (gap.to - gap.from) * 0.3;
      const start = mid(b).c + (pointed(id) ? 0 : (far ? 0.38 : -0.38) * b.cl);
      return [{ m: towardsEnd ? end(b).m : b.m, c: start }, { m, c: start }, { m, c }];
    };
    points[i] = [...leave(e.from, e.fromItem, free.a, down), ...leave(e.to, e.toItem, free.b, !down).reverse()];
  }
  reachFrom = Math.min(reachFrom, lane.near);
  if (planned.some((p) => p.far)) reachTo = Math.max(reachTo, lane.far);
  return { points, from: reachFrom, to: reachTo };
}
