/**
 * layout-graph.ts — the graph half of the layout engine: shared types and sizes, back edges, layers and the order
 * within a layer. Split out of layout-engine.ts so that nested-layout.ts can use it without an import cycle.
 *
 * Pure (R2).
 */

import type { DiagramSpec, LaneStyle, Node } from "./schema";

// ── Constants ──

export const SLIDE_W = 13.333; // inches (widescreen 16:9)
export const SLIDE_H = 7.5;

// ── Types ──

export interface NodePosition {
  nodeId: string;
  x: number;      // left (inches)
  y: number;      // top (inches)
  w: number;      // width (inches)
  h: number;      // height (inches)
  layer: number;   // assigned layer (0 = root)
  order: number;   // order within layer
  scale: number;   // layout scale factor (1.0 = no shrink)
}

export interface LaneInfo {
  laneId: string;
  label: string;
  crossOrigin: number;  // start position on cross-axis (inches)
  crossSize: number;    // size on cross-axis (inches)
  mainEnd?: number;     // where the band ends along the flow (inches); undefined = at the edge of the slide
  style: LaneStyle;
}

export interface ConnectionPoint {
  x: number;  // inches
  y: number;  // inches
}

/** cp indices: 0=top, 1=right, 2=bottom, 3=left */
export type CpIndex = 0 | 1 | 2 | 3;

export interface EdgeRoute {
  fromId: string;
  toId: string;
  points: ConnectionPoint[];  // waypoints in inches
  routeType: "direct" | "l_route" | "back_edge" | "cross_group";
}

// ── Graph Analysis ──

export function buildAdjacency(spec: DiagramSpec): {
  fwd: Map<string, string[]>;
  rev: Map<string, string[]>;
} {
  const fwd = new Map<string, string[]>();
  const rev = new Map<string, string[]>();
  for (const e of spec.edges) {
    if (!fwd.has(e.from)) fwd.set(e.from, []);
    fwd.get(e.from)!.push(e.to);
    if (!rev.has(e.to)) rev.set(e.to, []);
    rev.get(e.to)!.push(e.from);
  }
  return { fwd, rev };
}

export function findBackEdges(
  fwd: Map<string, string[]>,
  nodeIds: string[],
): Set<string> {
  const WHITE = 0, GRAY = 1, BLACK = 2;
  const color = new Map<string, number>();
  for (const nid of nodeIds) color.set(nid, WHITE);
  const backEdges = new Set<string>();

  function dfs(u: string): void {
    color.set(u, GRAY);
    for (const v of fwd.get(u) ?? []) {
      if (!color.has(v)) continue;
      if (color.get(v) === GRAY) {
        backEdges.add(`${u}->${v}`);
      } else if (color.get(v) === WHITE) {
        dfs(v);
      }
    }
    color.set(u, BLACK);
  }

  for (const nid of nodeIds) {
    if (color.get(nid) === WHITE) dfs(nid);
  }
  return backEdges;
}

export function isBackEdge(backEdges: Set<string>, from: string, to: string): boolean {
  return backEdges.has(`${from}->${to}`);
}

// ── Layer Assignment ──

export function assignLayers(spec: DiagramSpec): Map<string, number> {
  const { fwd } = buildAdjacency(spec);
  const nodeIds = spec.nodes.map((n) => n.id);

  // Detect back-edges and build DAG
  const backEdges = findBackEdges(fwd, nodeIds);
  const dagFwd = new Map<string, string[]>();
  const dagRev = new Map<string, string[]>();

  for (const [u, children] of fwd) {
    for (const v of children) {
      if (!isBackEdge(backEdges, u, v)) {
        if (!dagFwd.has(u)) dagFwd.set(u, []);
        dagFwd.get(u)!.push(v);
        if (!dagRev.has(v)) dagRev.set(v, []);
        dagRev.get(v)!.push(u);
      }
    }
  }

  // Find roots (no incoming edges in DAG)
  let roots = nodeIds.filter(
    (nid) => !dagRev.has(nid) || dagRev.get(nid)!.length === 0,
  );
  if (roots.length === 0 && nodeIds.length > 0) {
    roots = [nodeIds[0]];
  }

  // BFS longest path
  const layers = new Map<string, number>();
  const queue: string[] = [];
  for (const r of roots) {
    layers.set(r, 0);
    queue.push(r);
  }

  while (queue.length > 0) {
    const nid = queue.shift()!;
    const curLayer = layers.get(nid)!;
    for (const child of dagFwd.get(nid) ?? []) {
      const newLayer = curLayer + 1;
      if (!layers.has(child) || layers.get(child)! < newLayer) {
        layers.set(child, newLayer);
        queue.push(child);
      }
    }
  }

  // Assign disconnected nodes to layer 0
  for (const nid of nodeIds) {
    if (!layers.has(nid)) layers.set(nid, 0);
  }

  return layers;
}

// ── Node Ordering (Barycenter) ──

export function orderWithinLayers(
  spec: DiagramSpec,
  layers: Map<string, number>,
): Map<string, number> {
  const { fwd, rev } = buildAdjacency(spec);
  const nodeGroup = new Map<string, string | undefined>();
  for (const n of spec.nodes) nodeGroup.set(n.id, n.group);

  const groupOrder = new Map<string, number>();
  spec.groups.forEach((g, i) => groupOrder.set(g.id, i));

  function groupSortKey(nid: string): number[] {
    const gid = nodeGroup.get(nid);
    if (!gid) return [9999];
    const chain: number[] = [];
    let cur: string | undefined = gid;
    while (cur !== undefined) {
      chain.push(groupOrder.get(cur) ?? 9999);
      const grp = spec.groups.find((g) => g.id === cur);
      cur = grp?.parent;
    }
    chain.reverse();
    return chain;
  }

  // Group nodes by layer
  const layerNodes = new Map<number, string[]>();
  for (const n of spec.nodes) {
    const lyr = layers.get(n.id) ?? 0;
    if (!layerNodes.has(lyr)) layerNodes.set(lyr, []);
    layerNodes.get(lyr)!.push(n.id);
  }
  const numLayers = layerNodes.size > 0
    ? Math.max(...layerNodes.keys()) + 1
    : 0;

  const origIdx = new Map<string, number>();
  spec.nodes.forEach((n, i) => origIdx.set(n.id, i));

  // Step 1: Initial ordering (group-clustered, original order)
  const orders = new Map<string, number>();
  for (const layerIdx of [...layerNodes.keys()].sort((a, b) => a - b)) {
    const nids = layerNodes.get(layerIdx)!;
    const sorted = [...nids].sort((a, b) => {
      const ka = groupSortKey(a);
      const kb = groupSortKey(b);
      for (let i = 0; i < Math.max(ka.length, kb.length); i++) {
        const va = ka[i] ?? 9999;
        const vb = kb[i] ?? 9999;
        if (va !== vb) return va - vb;
      }
      return (origIdx.get(a) ?? 0) - (origIdx.get(b) ?? 0);
    });
    sorted.forEach((nid, i) => orders.set(nid, i));
  }

  // Helper: group-constrained reorder
  function groupConstrainedReorder(
    nids: string[],
    bary: Map<string, number>,
  ): string[] {
    // Partition into group clusters
    const clusters: Array<{ key: string; members: string[] }> = [];
    for (const nid of nids) {
      const gk = groupSortKey(nid).join(",");
      if (clusters.length > 0 && clusters[clusters.length - 1].key === gk) {
        clusters[clusters.length - 1].members.push(nid);
      } else {
        clusters.push({ key: gk, members: [nid] });
      }
    }

    // Sort within each cluster by barycenter
    for (const cl of clusters) {
      cl.members.sort(
        (a, b) =>
          (bary.get(a) ?? orders.get(a) ?? 0) -
          (bary.get(b) ?? orders.get(b) ?? 0),
      );
    }

    // Sort clusters by average barycenter
    clusters.sort((a, b) => {
      const avgA =
        a.members.reduce(
          (s, nid) => s + (bary.get(nid) ?? orders.get(nid) ?? 0),
          0,
        ) / a.members.length;
      const avgB =
        b.members.reduce(
          (s, nid) => s + (bary.get(nid) ?? orders.get(nid) ?? 0),
          0,
        ) / b.members.length;
      return avgA - avgB;
    });

    return clusters.flatMap((c) => c.members);
  }

  // Iterative barycenter sweeps
  const NUM_ITERATIONS = 4;
  for (let iter = 0; iter < NUM_ITERATIONS; iter++) {
    // Forward sweep: layer 0 → N-1
    for (let layerIdx = 1; layerIdx < numLayers; layerIdx++) {
      const nids = layerNodes.get(layerIdx);
      if (!nids || nids.length === 0) continue;

      const bary = new Map<string, number>();
      for (const nid of nids) {
        const parents = rev.get(nid) ?? [];
        const parentOrders = parents
          .filter((p) => orders.has(p))
          .map((p) => orders.get(p)!);
        if (parentOrders.length > 0) {
          bary.set(
            nid,
            parentOrders.reduce((a, b) => a + b, 0) / parentOrders.length,
          );
        }
      }

      const reordered = groupConstrainedReorder(nids, bary);
      reordered.forEach((nid, i) => orders.set(nid, i));
    }

    // Backward sweep: layer N-1 → 0
    for (let layerIdx = numLayers - 2; layerIdx >= 0; layerIdx--) {
      const nids = layerNodes.get(layerIdx);
      if (!nids || nids.length === 0) continue;

      const bary = new Map<string, number>();
      for (const nid of nids) {
        const children = fwd.get(nid) ?? [];
        const childOrders = children
          .filter((c) => orders.has(c))
          .map((c) => orders.get(c)!);
        if (childOrders.length > 0) {
          bary.set(
            nid,
            childOrders.reduce((a, b) => a + b, 0) / childOrders.length,
          );
        }
      }

      const reordered = groupConstrainedReorder(nids, bary);
      reordered.forEach((nid, i) => orders.set(nid, i));
    }
  }

  // Convert to integer orders
  const finalOrders = new Map<string, number>();
  for (const layerIdx of [...layerNodes.keys()].sort((a, b) => a - b)) {
    const nids = layerNodes.get(layerIdx)!;
    const sorted = [...nids].sort(
      (a, b) => (orders.get(a) ?? 0) - (orders.get(b) ?? 0),
    );
    sorted.forEach((nid, i) => finalOrders.set(nid, i));
  }

  return finalOrders;
}

// ── Node sizes ──

/** State-diagram pseudo-states (start/end) render as a small dot, not a full cell. */
export const MARKER_SIZE = 0.34;
export const isMarker = (n: Pick<Node, "shape">): boolean => n.shape === "start" || n.shape === "end";

/** Height (inches, before scaling) of every node. */
export function nodeHeights(spec: DiagramSpec): Map<string, number> {
  const nh = spec.layout.node_height;
  return new Map(spec.nodes.map((n) => {
    if (isMarker(n)) return [n.id, MARKER_SIZE];
    if (n.shape === "diamond") return [n.id, nh * 1.6];
    if (n.shape === "class" || n.shape === "entity") {
      // name compartment + one row per attribute/method (so the box fits its members)
      const members = (n.attributes?.length ?? 0) + (n.methods?.length ?? 0);
      return [n.id, 0.4 + Math.max(members, 1) * 0.26 + 0.1];
    }
    return [n.id, nh];
  }));
}
