/**
 * nested-layout.ts — diagrams with frames inside frames, or with lines that end at a frame (#268): each frame is laid
 * out on its own and then stands as one box in the row of its parent, so what belongs together stays together.
 *
 * A frame that lines can end at is written as a group plus a node of the same id (`isFrameNode`): the node is the
 * frame itself, not another box. Mermaid's composite state and a line to a `subgraph` come out this way. A diagram with
 * plain, unnested groups keeps the layout engine's own layout.
 *
 * Pure (R2).
 */
import type { DiagramSpec, Edge, Node } from "./schema";
import {
  SLIDE_W, SLIDE_H, MARKER_SIZE, assignLayers, isMarker, nodeHeights, orderWithinLayers,
  type ConnectionPoint, type NodePosition,
} from "./layout-graph";
import { flowAxes, loopRoom, routeLevel, type FlowBox, type Level, type LevelEdge, type Surroundings } from "./level-routes";
import { estTextWidth } from "./draw-target";
import { linesOfMovedBoxes } from "./moved-lines";
import { leastWidth } from "./diagram-node-text";

const MARGIN_X = 0.8;
const MARGIN_BOTTOM = 0.3;
const PAD = 0.22; // inside a frame
/** The strip a frame's name stands in (inches, before scaling): it holds 12pt down to two thirds of the size. */
export const NAME_H = 0.36;
const FRAME_NAME_PT = 11;
/** Where the flow runs across, `layout.node_width` below this makes each column only as wide as its longest name needs:
 *  a figure in half a slide then keeps its direction and its branches (figure-arrange asks for it). */
export const HUG_WIDTH = 1.5;
const HUG_PT = 11; // the size the names then have at least, before scaling
const LABEL_PT = 13; // what is kept free for a line's label: 12pt on the slide, in a figure drawn a little smaller
const LABEL_H = 0.22;
const MAX_LABEL = 1.8;

/** Is this node the frame of the group with its id? Not when it stands inside that group, or says something the
 *  group's own name does not: then it is a box of its own. */
export function isFrameNode(spec: DiagramSpec, node: Node): boolean {
  const group = spec.groups.find((g) => g.id === node.id);
  return !!group && node.group !== node.id && (node.label === node.id || node.label === group.label)
    && !node.sublabel && !node.icon
    && (spec.nodes.some((n) => n.group === node.id) || spec.groups.some((g) => g.parent === node.id));
}

/** Does this module lay the diagram out? Besides nested diagrams it takes flows whose lines need room between or beside
 *  the boxes: there and back between two of them, past a step (#1115), or back around groups. */
export function isNested(spec: DiagramSpec): boolean {
  if (spec.lanes.length > 0) return false;
  if (spec.groups.length === 0) return needsRoom(spec);
  const frames = spec.nodes.filter((n) => spec.groups.some((g) => g.id === n.id));
  if (!frames.every((n) => isFrameNode(spec, n))) return false;
  const ids = new Set(spec.groups.map((g) => g.id));
  return (frames.length > 0 || spec.groups.some((g) => g.parent !== undefined) || needsRoom(spec))
    && spec.nodes.every((n) => n.group === undefined || ids.has(n.group)) && parentsAreSound(spec);
}

function needsRoom(spec: DiagramSpec): boolean {
  if ((spec.type !== "flowchart" && spec.type !== "network") || spec.nodes.some((n) => n.shape === "class" || n.shape === "entity")) return false;
  const edges = spec.edges.filter((e) => e.from !== e.to);
  const pairs = new Set(edges.map((e) => `${e.from}->${e.to}`));
  if (edges.some((e) => pairs.has(`${e.to}->${e.from}`))) return true;
  const layer = assignLayers(spec);
  const steps = edges.map((e) => (layer.get(e.to) ?? 0) - (layer.get(e.from) ?? 0));
  return steps.some((s) => s > 1 || (s < 0 && spec.groups.length > 0)) || (spec.groups.length > 0 && entersGroup(spec));
}

/** Does a line lead from a box outside all groups into a group, or out of one? The layout engine puts such boxes in a
 *  band of their own beside the groups; here they stand in line with what they are joined to (#1328). */
function entersGroup(spec: DiagramSpec): boolean {
  const grouped = new Map(spec.nodes.map((n) => [n.id, n.group !== undefined]));
  return spec.edges.some((e) => grouped.has(e.from) && grouped.has(e.to) && grouped.get(e.from) !== grouped.get(e.to));
}

/** The dashed lines between two boxes that both follow from the same one: what is beside each other, not a step. */
function sideLinks(edges: readonly Edge[]): Set<Edge> {
  const before = (id: string) => new Set(edges.filter((e) => e.to === id && !e.style?.dash && e.from !== id).map((e) => e.from));
  return new Set(edges.filter((e) => e.style?.dash && e.from !== e.to && [...before(e.from)].some((id) => before(e.to).has(id))));
}

/** The nodes that are drawn as boxes: all but the frames. */
export const boxNodesOf = (spec: DiagramSpec): Node[] => (isNested(spec) ? spec.nodes.filter((n) => !isFrameNode(spec, n)) : spec.nodes);

function parentsAreSound(spec: DiagramSpec): boolean {
  const parent = new Map(spec.groups.map((g) => [g.id, g.parent]));
  return spec.groups.every((g) => {
    let up = g.parent;
    for (let i = 0; up !== undefined; i++) {
      if (i > spec.groups.length || !parent.has(up)) return false;
      up = parent.get(up);
    }
    return true;
  });
}

const isAcross = (spec: DiagramSpec): boolean => spec.direction === "LR" || spec.direction === "RL";
const labelWidth = (text: string): number => Math.min(MAX_LABEL, (estTextWidth(text, LABEL_PT) + LABEL_PT * 0.4) / 72);
/** Room across the flow for a line's label beside a lane. */
export const labelRoomOf = (spec: DiagramSpec, e: Edge): number => (!e.label ? 0 : isAcross(spec) ? LABEL_H : labelWidth(e.label));
/** Can lines only meet the middle of a side of this shape? */
export const isPointed = (n: Node | undefined): boolean => ["diamond", "circle", "oval", "start", "end"].includes(n?.shape ?? "");

/** The diagram as a tree of levels; "" is the slide itself. */
interface Tree {
  parent: (id: string) => string;
  levels: Map<string, Level>;
  /** The spec edges of each level, in the order of its `edges`. */
  edgesOf: Map<string, Edge[]>;
  around: Omit<Surroundings, "boxes" | "unit">;
}

function treeOf(spec: DiagramSpec): Tree {
  const groups = new Map(spec.groups.map((g) => [g.id, g]));
  const nodes = new Map(spec.nodes.map((n) => [n.id, n]));
  const parent = (id: string): string => (groups.has(id) ? groups.get(id)!.parent : nodes.get(id)?.group) ?? "";
  const holds = (outer: string, inner: string): boolean => {
    for (let cur = inner; cur !== ""; cur = parent(cur)) if (cur === outer) return true;
    return outer === "";
  };
  const filled = (id: string): boolean => spec.nodes.some((n) => !groups.has(n.id) && holds(id, n.id));
  /** The box of `level` that holds `id`. */
  const itemIn = (level: string, id: string): string => {
    let cur = id;
    while (parent(cur) !== level) cur = parent(cur);
    return cur;
  };
  const itemsOf = (level: string): string[] => {
    // In the order written, a frame where the first thing in it stands: a line back is told by what came first.
    const written = spec.nodes.filter((n) => !groups.has(n.id) && holds(level, n.id));
    const items = [...written.filter((n) => n.shape === "start"), ...written.filter((n) => n.shape !== "start")];
    return [...new Set(items.map((n) => itemIn(level, n.id)))];
  };

  const edgesOf = new Map<string, Edge[]>([["", []], ...spec.groups.map((g): [string, Edge[]] => [g.id, []])]);
  const known = (id: string) => nodes.has(id) || (groups.has(id) && filled(id));
  for (const e of spec.edges) {
    if (!known(e.from) || !known(e.to)) continue;
    let level = parent(e.from);
    while (!holds(level, e.to) || level === e.to) level = parent(level);
    edgesOf.get(level)!.push(e);
  }

  const beside = sideLinks(spec.edges);
  const levels = new Map<string, Level>();
  for (const [level, own] of edgesOf) {
    const items = itemsOf(level);
    const edges = own.map((e): LevelEdge => ({
      from: e.from, to: e.to, fromItem: itemIn(level, e.from), toItem: itemIn(level, e.to),
      labelRoom: labelRoomOf(spec, e),
      srcPort: e.style?.srcPort, tgtPort: e.style?.tgtPort,
    }));
    const rowsBy = (steps: readonly LevelEdge[]): string[][] => {
      const graph: DiagramSpec = {
        ...spec, groups: [],
        nodes: items.map((id): Node => ({ id, label: "", shape: "rect" })),
        edges: steps.filter((e) => e.fromItem !== e.toItem).map((e) => ({ from: e.fromItem, to: e.toItem })),
      };
      const layer = assignLayers(graph);
      const order = orderWithinLayers(graph, layer);
      return [...new Set(layer.values())].sort((a, b) => a - b)
        .map((l) => items.filter((id) => layer.get(id) === l).sort((a, b) => order.get(a)! - order.get(b)!));
    };
    // A branch keeps its boxes in one row when a dashed line between them is all that would part them; when the two do
    // not end up next to each other, the line is a step like any other.
    const links = edges.filter((e, i) => beside.has(own[i]) && e.from === e.fromItem && e.to === e.toItem);
    const apart = rowsBy(edges.filter((e) => !links.includes(e)));
    const neighbours = links.every((e) => apart.every((ids) => !ids.includes(e.from) || !ids.includes(e.to) || Math.abs(ids.indexOf(e.from) - ids.indexOf(e.to)) === 1));
    const rows = links.length > 0 && neighbours ? apart : rowsBy(edges);
    levels.set(level, { rows, edges });
  }
  const pointed = (id: string): boolean => !groups.has(id) && isPointed(nodes.get(id));
  return { parent, levels, edgesOf, around: { holds, pointed } };
}

/** The boxes from the one start to the one end of a level, one in each row: they stand in a straight line, and what
 *  branches off stands beside it. Empty when the level has no such line (a tree, regions side by side). */
function spineOf({ rows, edges }: Level): ReadonlySet<string> {
  if (rows.length < 3 || rows[0].length > 1 || rows[rows.length - 1].length > 1) return new Set();
  const path = [rows[rows.length - 1][0]];
  for (let r = rows.length - 2; r >= 0; r--) {
    const before = rows[r].find((id) => edges.some((e) => e.fromItem === id && e.toItem === path[0]));
    if (before === undefined) return new Set();
    path.unshift(before);
  }
  return new Set(path);
}

interface Placed {
  boxes: Map<string, FlowBox>;
  ml: number;
  cl: number;
  /** The line across the flow that neighbours are centred on. */
  axis: number;
}

export function nestedLayout(spec: DiagramSpec, contentTop: number): NodePosition[] {
  const tree = treeOf(spec);
  const across = isAcross(spec);
  const heights = nodeHeights(spec);
  const { node_width: nw, h_gap: itemGap, v_gap } = spec.layout;
  const byId = new Map(spec.nodes.map((n) => [n.id, n]));
  const names = new Map(spec.groups.map((g) => [g.id, g.label]));

  const widths = new Map<string, number>();
  if (across && nw < HUG_WIDTH) {
    for (const { rows } of tree.levels.values()) for (const ids of rows) {
      const own = ids.flatMap((id) => (names.has(id) || isMarker(byId.get(id)!) ? [] : [byId.get(id)!]));
      const width = Math.max(0, ...own.map((n) => leastWidth(n, heights.get(n.id)!, HUG_PT, 2)));
      for (const n of own) widths.set(n.id, width);
    }
  }

  /** The gap after a row: the labels that stand in it need their room along the flow, a dot needs less than a box. */
  const gapAfter = ({ rows, edges }: Level, r: number): number => {
    const dots = [rows[r], rows[r + 1]].some((ids) => ids.every((id) => byId.has(id) && !names.has(id) && isMarker(byId.get(id)!)));
    const here = edges.filter((e) => (rows[r].includes(e.fromItem) && rows[r + 1].includes(e.toItem)) || (rows[r].includes(e.toItem) && rows[r + 1].includes(e.fromItem)));
    const labels = spec.edges.filter((e) => e.label && here.some((h) => h.from === e.from && h.to === e.to));
    const room = across ? Math.max(0, ...labels.map((e) => labelWidth(e.label!) + 0.3)) : 0;
    return Math.max(v_gap * (dots ? 0.5 : 0.65), room);
  };

  /** The gap after the k-th box of a row: a line between the two needs room for itself and its label. */
  const gapBeside = ({ edges }: Level, ids: readonly string[], k: number): number => {
    const own = edges.filter((e) => (e.from === ids[k] && e.to === ids[k + 1]) || (e.to === ids[k] && e.from === ids[k + 1]));
    if (own.length === 0) return itemGap;
    const labels = spec.edges.filter((e) => e.label && own.some((o) => o.from === e.from && o.to === e.to));
    return Math.max(itemGap, across ? 0.5 : 0.45, ...(across ? [] : labels.map((e) => labelWidth(e.label!) + 0.3)));
  };

  /** A dot beside other boxes keeps a box's width, so that it stands in line with what follows it. */
  const inCell = (p: Placed, alone: boolean): Placed => {
    const cell = across ? spec.layout.node_height : nw;
    return alone || p.cl > MARKER_SIZE ? p : shifted(p.boxes, 0, (cell - p.cl) / 2, p.ml, cell, cell / 2);
  };

  const place = (id: string): Placed => {
    if (id !== "" && !names.has(id)) {
      const node = byId.get(id)!;
      const [w, h] = isMarker(node) ? [MARKER_SIZE, MARKER_SIZE] : [widths.get(id) ?? nw, heights.get(id)!];
      const [ml, cl] = across ? [w, h] : [h, w];
      return { boxes: new Map([[id, { m: 0, c: 0, ml, cl }]]), ml, cl, axis: cl / 2 };
    }
    const level = tree.levels.get(id)!;
    const boxes = new Map<string, FlowBox>();
    const spine = spineOf(level);
    let m = 0;
    level.rows.forEach((ids, r) => {
      const alone = ids.length === 1;
      const items = ids.map((item) => ({ ...inCell(place(item), alone), loop: Math.max(0, ...level.edges.filter((e) => e.from === item && e.to === item).map(loopRoom)) }));
      const depth = Math.max(...items.map((i) => i.ml));
      const gaps = ids.map((_, k) => (k < ids.length - 1 ? gapBeside(level, ids, k) : 0));
      const width = items.reduce((sum, i, k) => sum + i.cl + i.loop + gaps[k], 0) - items[items.length - 1].loop;
      const main = ids.findIndex((item) => spine.has(item));
      const before = items.slice(0, Math.max(0, main)).reduce((sum, i, k) => sum + i.cl + i.loop + gaps[k], 0);
      let c = items.length === 1 ? -items[0].axis : main >= 0 ? -before - items[main].axis : -width / 2;
      items.forEach((item, k) => {
        for (const [key, b] of item.boxes) boxes.set(key, { ...b, m: b.m + m + (depth - item.ml) / 2, c: b.c + c });
        c += item.cl + item.loop + gaps[k];
      });
      m += depth + (r < level.rows.length - 1 ? gapAfter(level, r) : 0);
    });
    const reach = routeLevel(level, { ...tree.around, boxes, unit: 1 });
    if (id === "") return shifted(boxes, 0, -reach.from, m, reach.to - reach.from, -reach.from);

    // The frame: its name stands at the top, which is where the flow starts (TB), ends (BT) or one side (LR, RL).
    const nameW = (estTextWidth(names.get(id)!, FRAME_NAME_PT) + 20) / 72;
    const top = PAD + NAME_H;
    const pad = across ? { m0: PAD, m1: PAD, c0: top } : { m0: spec.direction === "BT" ? PAD : top, m1: spec.direction === "BT" ? top : PAD, c0: PAD };
    const inner = reach.to - reach.from;
    const extra = Math.max(0, nameW - (across ? m : inner) - 2 * PAD) / 2;
    const [em, ec] = across ? [extra, 0] : [0, extra];
    const ml = m + pad.m0 + pad.m1 + 2 * em;
    const cl = inner + pad.c0 + PAD + 2 * ec;
    const out = shifted(boxes, pad.m0 + em, pad.c0 + ec - reach.from, ml, cl, pad.c0 + ec - reach.from);
    out.boxes.set(id, { m: 0, c: 0, ml, cl });
    return out;
  };

  const whole = place("");
  const [w, h] = across ? [whole.ml, whole.cl] : [whole.cl, whole.ml];
  const room = { w: SLIDE_W - 2 * MARGIN_X, h: SLIDE_H - contentTop - MARGIN_BOTTOM };
  const scale = Math.min(room.w / w, room.h / h, 1);
  const left = MARGIN_X + (room.w - w * scale) / 2;
  const topY = contentTop + (room.h - h * scale) / 2;
  const backwards = spec.direction === "BT" || spec.direction === "RL";
  const depth = (id: string): number => { let d = 0; for (let p = tree.parent(id); p !== ""; p = tree.parent(p)) d++; return d; };

  // Frames first, outer before inner: what is drawn (and clicked) on top comes last.
  const ids = [...whole.boxes.keys()].sort((a, b) => Number(names.has(b)) - Number(names.has(a)) || depth(a) - depth(b));
  const positions = ids.map((id): NodePosition => {
    const b = whole.boxes.get(id)!;
    const m = backwards ? whole.ml - b.m - b.ml : b.m;
    const [x, y, bw, bh] = across ? [m, b.c, b.ml, b.cl] : [b.c, m, b.cl, b.ml];
    const { rows } = tree.levels.get(tree.parent(id))!;
    const layer = rows.findIndex((r) => r.includes(id));
    const o = byId.get(id)?.override;
    return {
      nodeId: id, x: o?.x ?? left + x * scale, y: o?.y ?? topY + y * scale, w: o?.w ?? bw * scale, h: o?.h ?? bh * scale,
      layer, order: rows[layer].indexOf(id), scale,
    };
  });
  return spec.nodes.some((n) => n.override) ? holdingMembers(spec, positions, tree) : positions;
}

function shifted(boxes: Map<string, FlowBox>, dm: number, dc: number, ml: number, cl: number, axis: number): Placed {
  return { boxes: new Map([...boxes].map(([id, b]) => [id, { ...b, m: b.m + dm, c: b.c + dc }])), ml, cl, axis };
}

/** A box moved by hand takes the frames around it along: each is drawn anew around what it holds (#1332), its lines
 *  beside the boxes and its name included. The other frames stay. */
function holdingMembers(spec: DiagramSpec, positions: NodePosition[], tree: Tree): NodePosition[] {
  const out = new Map(positions.map((p) => [p.nodeId, { ...p }]));
  const names = new Map(spec.groups.map((g) => [g.id, g.label]));
  const axes = flowAxes(spec.direction);
  const moved = spec.nodes.filter((n) => n.override).map((n) => n.id);
  for (const { nodeId } of [...positions].reverse()) { // inner frames first
    if (!names.has(nodeId) || !moved.some((id) => id !== nodeId && tree.around.holds(nodeId, id))) continue;
    const frame = out.get(nodeId)!;
    const level = tree.levels.get(nodeId)!;
    const inner = level.rows.flat().map((id) => out.get(id)!);
    const [pad, unit] = [PAD * frame.scale, frame.scale];
    let [x0, x1] = [Math.min(...inner.map((p) => p.x)), Math.max(...inner.map((p) => p.x + p.w))];
    let [y0, y1] = [Math.min(...inner.map((p) => p.y)), Math.max(...inner.map((p) => p.y + p.h))];
    const boxes = new Map([...out].map(([id, p]): [string, FlowBox] => [id, axes.box(p)]));
    for (const p of planned(spec, [...out.values()], tree, nodeId, boxes, unit)) {
      [x0, x1, y0, y1] = [Math.min(x0, p.x), Math.max(x1, p.x), Math.min(y0, p.y), Math.max(y1, p.y)];
    }
    const nameW = ((estTextWidth(names.get(nodeId)!, FRAME_NAME_PT) + 20) / 72) * unit;
    Object.assign(frame, { x: x0 - pad, y: y0 - pad - NAME_H * unit, w: Math.max(nameW, x1 - x0 + 2 * pad), h: y1 - y0 + 2 * pad + NAME_H * unit });
  }
  return positions.map((p) => out.get(p.nodeId)!);
}

/** The points of the lines of one level, as they are drawn once boxes were moved. */
function planned(spec: DiagramSpec, positions: NodePosition[], tree: Tree, id: string, boxes: ReadonlyMap<string, FlowBox>, unit: number): ConnectionPoint[] {
  const own = tree.edgesOf.get(id)!;
  const { points } = routeLevel(tree.levels.get(id)!, { ...tree.around, boxes, unit });
  const lines = own.map((edge, i) => ({ edge, routeType: "direct", points: points[i].map(flowAxes(spec.direction).point) }));
  return linesOfMovedBoxes(spec, positions, lines, true).flatMap((l) => l.points);
}

/** The line of every edge, for boxes where `nestedLayout` put them. */
export function nestedRoutes(spec: DiagramSpec, positions: readonly NodePosition[]): Map<Edge, ConnectionPoint[]> {
  const tree = treeOf(spec);
  const axes = flowAxes(spec.direction);
  const boxes = new Map(positions.map((p): [string, FlowBox] => [p.nodeId, axes.box(p)]));
  const out = new Map<Edge, ConnectionPoint[]>();
  for (const [id, level] of tree.levels) {
    if (level.rows.length === 0) continue;
    const { points } = routeLevel(level, { ...tree.around, boxes, unit: positions[0].scale });
    tree.edgesOf.get(id)!.forEach((e, i) => out.set(e, points[i].map(axes.point)));
  }
  return out;
}
