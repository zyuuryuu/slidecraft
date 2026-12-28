/**
 * lane-pack.ts — lanes that hug their boxes (#1113).
 *
 * Lanes share out the whole slide, so in a half-slide column they are mostly empty and their text is tiny. With a gap of
 * PACKED_GAP or less (`layout.h_gap`, what figure-arrange asks for in a small place) each lane is only as wide as the
 * boxes in it, and ends behind the last one. The boxes keep their size, their order and their steps. Pure (R2).
 */
import type { DiagramSpec } from "./schema";
import type { LaneInfo, NodePosition } from "./layout-graph";

/** A smaller gap between boxes than anyone gets by default (0.5): the sign that room is scarce. */
export const PACKED_GAP = 0.3;
const LANE_GAP = 0.05;
const MIN_LANE = 1.2; // inches: a lane without boxes still shows its name

interface Lanes { positions: NodePosition[]; laneInfos: LaneInfo[] }

/** @param mainStart where the first step stands, behind the names of the lanes. */
export function packLanes(spec: DiagramSpec, { positions, laneInfos }: Lanes, mainStart: number): Lanes {
  const gap = spec.layout.h_gap;
  if (gap > PACKED_GAP || positions.length === 0) return { positions, laneInfos };
  const flat = spec.direction === "LR" || spec.direction === "RL"; // lanes are rows
  const across = (p: NodePosition): [number, number] => (flat ? [p.y, p.h] : [p.x, p.w]);
  const along = (p: NodePosition): [number, number] => (flat ? [p.x, p.w] : [p.y, p.h]);
  const start = Math.min(...laneInfos.map((l) => l.crossOrigin));
  const ids = new Set(laneInfos.map((l) => l.laneId));
  const laneOf = new Map(spec.nodes.map((n) => [n.id, n.lane && ids.has(n.lane) ? n.lane : "__default__"]));

  // A flow that runs backwards starts at the far end of the slide: bring it up to the names of the lanes.
  const backBy = Math.min(...positions.map((p) => along(p)[0])) - mainStart;

  let cross = start;
  const shift = new Map<string, number>();
  const packed = laneInfos.map((l) => {
    const own = positions.filter((p) => laneOf.get(p.nodeId) === l.laneId).map(across);
    const lo = Math.min(...own.map(([a]) => a)), hi = Math.max(...own.map(([a, size]) => a + size));
    const size = Math.max(MIN_LANE, own.length ? hi - lo + 2 * gap : 0);
    shift.set(l.laneId, own.length ? cross + (size - (hi - lo)) / 2 - lo : 0);
    const info = { ...l, crossOrigin: cross, crossSize: size };
    cross += size + LANE_GAP;
    return info;
  });
  const moved = positions.map((p) => {
    const by = shift.get(laneOf.get(p.nodeId)!) ?? 0;
    return flat ? { ...p, y: p.y + by, x: p.x - backBy } : { ...p, x: p.x + by, y: p.y - backBy };
  });
  const mainEnd = Math.max(...moved.map((p) => along(p)[0] + along(p)[1])) + gap;
  return { positions: moved, laneInfos: packed.map((l) => ({ ...l, mainEnd })) };
}
