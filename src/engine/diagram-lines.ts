/**
 * diagram-lines.ts — where every connector of a box-and-line figure runs.
 *
 * The layout engine plans each line by itself: two boxes that are slightly out of line get a slanted one, and a line
 * past a step runs through the boxes of that step (#1115). When a figure has such a line, or two boxes with a line there
 * and back, all its lines come from the router of nested diagrams instead (level-routes: right angles, around boxes,
 * there and back side by side). Every other figure keeps the lines it had. The boxes never move.
 *
 * Pure (R2).
 */
import type { DiagramSpec, Edge } from "./schema";
import {
  assignLayers, buildAdjacency, classifyEdgeRoute, computePortOffsets, findBackEdges, isBackEdge, planEdgeRoute,
  type ConnectionPoint, type NodePosition,
} from "./layout-engine";
import { nearDetour } from "./diagram-detour";
import { flowAxes, routeLevel, type LevelEdge } from "./level-routes";
import { linesOfMovedBoxes } from "./moved-lines";
import { isNested, isPointed, labelRoomOf, nestedRoutes } from "./nested-layout";

export interface PlannedLine { edge: Edge; routeType: string; points: ConnectionPoint[] }
export type GroupBounds = ReadonlyMap<string, [number, number, number, number]>;

/** The line of every edge between placed boxes. `routed` = by level-routes; several plain lines from one box may then
 *  not be drawn as a bus. */
export function planLines(spec: DiagramSpec, positions: readonly NodePosition[], groups: GroupBounds): { lines: PlannedLine[]; routed: boolean } {
  // A line back is dashed, unless it runs beside the line there; the transitions of a state diagram are all alike.
  const pairs = new Set(spec.edges.map((e) => `${e.from}->${e.to}`));
  const back = findBackEdges(buildAdjacency(spec).fwd, spec.nodes.map((n) => n.id));
  const states = spec.nodes.some((n) => n.shape === "start" || n.shape === "end");
  const isLineBack = (e: Edge): boolean => !states && isBackEdge(back, e.from, e.to) && (e.from === e.to || !pairs.has(`${e.to}->${e.from}`));
  if (isNested(spec)) {
    const routes = nestedRoutes(spec, positions);
    const lines = spec.edges.flatMap((edge) => {
      const points = routes.get(edge) ?? [];
      return points.length > 1 ? [{ edge, routeType: isLineBack(edge) ? "back_edge" : "direct", points }] : [];
    });
    return { lines: linesOfMovedBoxes(spec, positions, lines, true), routed: true };
  }
  const own = linesOfMovedBoxes(spec, positions, eachByItself(spec, positions, groups), false);
  if (!needsRouter(spec, own, positions)) return { lines: own, routed: false };
  return { lines: byRouter(spec, own, positions, groups).map((l) => ({ ...l, routeType: isLineBack(l.edge) ? "back_edge" : "direct" })), routed: true };
}

function eachByItself(spec: DiagramSpec, positions: readonly NodePosition[], groups: GroupBounds): PlannedLine[] {
  const at = new Map(positions.map((p) => [p.nodeId, p]));
  const shape = new Map<string, string>(spec.nodes.map((n) => [n.id, n.shape]));
  const groupOf = new Map(spec.nodes.map((n) => [n.id, n.group]));
  const layers = assignLayers(spec);
  const back = findBackEdges(buildAdjacency(spec).fwd, spec.nodes.map((n) => n.id));
  const ports = computePortOffsets(spec, at, layers, back);
  const [leaveTogether, arriveTogether] = [trunks(spec, "from"), trunks(spec, "to")];
  const bounds = [...positions.map((p) => [p.x, p.y, p.x + p.w, p.y + p.h] as const), ...groups.values()];
  return spec.edges.flatMap((edge) => {
    const from = at.get(edge.from);
    const to = at.get(edge.to);
    if (!from || !to) return [];
    const routeType = classifyEdgeRoute(edge.from, edge.to, at, layers, groupOf, new Map(groups), spec.direction, back);
    const [ownSrc, ownTgt] = ports.get(`${edge.from}->${edge.to}`) ?? [0, 0];
    const [autoSrc, autoTgt] = [leaveTogether.has(edge.from) ? 0 : ownSrc, arriveTogether.has(edge.to) ? 0 : ownTgt];
    // A manual srcPort/tgtPort overrides the auto port spread (move the start/end).
    const points = planEdgeRoute(from, to, shape.get(edge.from) ?? "rect", shape.get(edge.to) ?? "rect", spec.direction, routeType,
      edge.style?.srcPort ?? autoSrc, edge.style?.tgtPort ?? autoTgt);
    return [{ edge, routeType, points: isBackEdge(back, edge.from, edge.to) ? nearDetour(points, bounds, spec.direction) : points }];
  });
}

/** The boxes whose lines out (or in) are all plain: they share one place on the side and part in the gap, like a tree's. A
 *  label, a decoration at the end or a place chosen by hand needs a place of its own. */
function trunks(spec: DiagramSpec, end: "from" | "to"): Set<string> {
  const plain = (e: Edge): boolean => !e.label && !e.relation && !e.srcCard && !e.tgtCard && !e.style?.srcPort && !e.style?.tgtPort;
  const mixed = new Set(spec.edges.filter((e) => !plain(e)).map((e) => e[end]));
  return new Set(spec.edges.map((e) => e[end]).filter((id) => !mixed.has(id)));
}

const SLANT = 0.02; // inches: less is not seen

/** Does a line slant, run through a box that is not its own, or go there and back between two boxes? */
function needsRouter(spec: DiagramSpec, lines: readonly PlannedLine[], positions: readonly NodePosition[]): boolean {
  if (spec.nodes.some((n) => n.override)) return false; // boxes moved by hand no longer stand in rows
  const pairs = new Set(spec.edges.map((e) => `${e.from}->${e.to}`));
  return lines.some(({ edge, points }) =>
    (edge.from !== edge.to && pairs.has(`${edge.to}->${edge.from}`))
    || points.slice(1).some((q, i) => {
      const p = points[i];
      if (Math.abs(p.x - q.x) > SLANT && Math.abs(p.y - q.y) > SLANT) return true;
      return positions.some((b) => b.nodeId !== edge.from && b.nodeId !== edge.to
        && Math.max(p.x, q.x) > b.x && Math.min(p.x, q.x) < b.x + b.w && Math.max(p.y, q.y) > b.y && Math.min(p.y, q.y) < b.y + b.h);
    }));
}

function byRouter(spec: DiagramSpec, own: readonly PlannedLine[], positions: readonly NodePosition[], groups: GroupBounds): Omit<PlannedLine, "routeType">[] {
  const axes = flowAxes(spec.direction);
  const boxes = new Map(positions.map((p) => [p.nodeId, axes.box(p)]));
  const rows = [...new Set(positions.map((p) => p.layer))].sort((a, b) => a - b)
    .map((l) => positions.filter((p) => p.layer === l).map((p) => p.nodeId));
  const edges = own.map(({ edge }): LevelEdge => ({
    from: edge.from, to: edge.to, fromItem: edge.from, toItem: edge.to,
    labelRoom: labelRoomOf(spec, edge), srcPort: edge.style?.srcPort, tgtPort: edge.style?.tgtPort,
  }));
  const shape = new Map(spec.nodes.map((n) => [n.id, n]));
  const { points } = routeLevel({ rows, edges }, {
    boxes, holds: (a, b) => a === b, pointed: (id) => isPointed(shape.get(id)), unit: positions[0].scale,
    beside: [...groups.values()].map(([x, y, x1, y1]) => axes.box({ x, y, w: x1 - x, h: y1 - y })),
  });
  return own.map(({ edge }, i) => ({ edge, points: points[i].map(axes.point) }));
}
