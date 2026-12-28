/**
 * diagram-painter.ts — Backend-agnostic diagram drawing orchestration.
 *
 * The SINGLE source of truth for how a DiagramSpec is drawn. It computes
 * geometry via layout-engine and issues abstract draw commands against a
 * DrawTarget (draw-target.ts). Two backends consume it:
 *   - PptxDrawTarget (pptx-writer.ts)  → editable PPTX shapes
 *   - SvgDrawTarget  (svg-writer.ts)   → SVG for the live preview
 * Because both go through paintDiagram(), the preview and the PPTX can never
 * structurally diverge (WYSIWYG by construction).
 *
 * Drawing primitives live in diagram-draw.ts (nodes/edges/labels) and
 * diagram-zones.ts (groups/lanes/buses). Coordinates are inches.
 */

import { type DiagramSpec, type EdgeStyle } from "./schema";
import { DEFAULT_THEME } from "./theme";
import { chosenColor, labelInk } from "./diagram-label-ink";
import { placeEdgeLabelsLarge, type Segment } from "./edge-label-place";
import { nearDetour } from "./diagram-detour";
import {
  computeLayout,
  computeLayoutWithLanes,
  assignLayers,
  buildAdjacency,
  findBackEdges,
  isBackEdge,
  classifyEdgeRoute,
  computePortOffsets,
  planEdgeRoute,
  type NodePosition,
  type LaneInfo,
} from "./layout-engine";
import { isFrameNode, isNested, nestedRoutes } from "./nested-layout";
import {
  scaledFontSize,
  TransformedTarget,
  arrangedSpec,
  fitTransform,
  type DrawTarget,
  type PaintOptions,
} from "./draw-target";
import { paintShape, paintPath, paintHeaderBar, umlEdgeStyle, paintUmlMarker, paintCrowFoot, endMarkBox, CROW_FOOT_REACH, UML_MARKER_REACH } from "./diagram-draw";
import { computeSequenceLayout, paintSequence } from "./diagram-sequence";
import { computeTimelineLayout, paintTimeline } from "./diagram-timeline";
import { computeQuadrantLayout, paintQuadrant } from "./diagram-quadrant";
import { computePieLayout, paintPie } from "./diagram-pie";
import { ganttColors } from "./series-colors";
import { computeGanttLayout, paintGantt } from "./diagram-gantt";
import { computeJourneyLayout, paintJourney } from "./diagram-journey";
import { computeXychartLayout, paintXychart } from "./diagram-xychart";
import { computeScatterLayout, paintScatter } from "./diagram-scatter";
import { computeRadarLayout, paintRadar } from "./diagram-radar";
import { computeKpiLayout, paintKpi } from "./diagram-kpi";
import { nodeTextScale } from "./diagram-node-text";
import { resolveNodeStyle } from "./diagram-node-style";
import { EDGE_TEXT_PT } from "./figure-text";
import { paintGroupZones, paintSwimlanes, paintFanInBus, paintFanOutBus } from "./diagram-zones";

export { resolveNodeStyle };
// Re-export the draw abstraction so backends import everything from one place.
export type {
  DrawTarget,
  Box,
  LineSpec,
  TextRun,
  TextOpts,
  EdgeLineOpts,
  PaintOptions,
} from "./draw-target";

/** Wrap a "second engine" paint in the region/transform fit + one top-level group
 *  (so it exports as a single PPTX object). Shared by all non-node-edge engines. */
function paintFitted(
  t: DrawTarget,
  options: PaintOptions,
  bbox: { minX: number; minY: number; maxX: number; maxY: number },
  paint: (dt: DrawTarget) => void,
): void {
  let dt: DrawTarget = t;
  if (options.transform) {
    const { scale, offsetX, offsetY } = options.transform;
    dt = new TransformedTarget(t, scale, offsetX, offsetY);
  } else if (options.region) {
    const { scale, offsetX, offsetY } = fitTransform(bbox, options.region);
    dt = new TransformedTarget(t, scale, offsetX, offsetY);
  }
  dt.beginGroup();
  paint(dt);
  dt.endGroup();
}

/** A node-edge diagram's node positions (full-slide inches) and the transform that confines it to a region
 *  (an explicit `transform` wins over `region` — the fixed transform while dragging). ONE computation that
 *  paintDiagram draws by and diagramNodeBoxes reads (#858 marks on nodes, R8). */
export function nodeEdgeLayout(spec: DiagramSpec, contentTop: number, options: PaintOptions): {
  positions: NodePosition[];
  laneInfos: LaneInfo[];
  transform?: { scale: number; offsetX: number; offsetY: number };
} {
  const lanes = spec.lanes.length > 0 ? computeLayoutWithLanes(spec, contentTop) : undefined;
  const positions = lanes ? lanes.positions : computeLayout(spec, contentTop);
  const laneInfos = lanes ? lanes.laneInfos : [];
  if (options.transform) return { positions, laneInfos, transform: options.transform };
  if (!options.region || positions.length === 0) return { positions, laneInfos };
  const bbox = {
    minX: Math.min(...positions.map((p) => p.x)),
    minY: Math.min(...positions.map((p) => p.y)),
    maxX: Math.max(...positions.map((p) => p.x + p.w)),
    maxY: Math.max(...positions.map((p) => p.y + p.h)),
  };
  return { positions, laneInfos, transform: fitTransform(bbox, options.region) };
}

/** Where the diagram body starts (inches): below the header bar / plain title, else 0.8. */
function contentTopOf(spec: DiagramSpec, options: PaintOptions): number {
  const title = options.omitTitle ? undefined : spec.title;
  return title && (options.useHeaderBar ?? true) ? 1.35 : 0.8;
}

/** #858: each node's box (slide inches) exactly as paintDiagram draws it with `options`, or undefined for a
 *  diagram type that has no node-edge layout (sequence / pie / gantt …). */
export function diagramNodeBoxes(written: DiagramSpec, options: PaintOptions = {}): Map<string, { x: number; y: number; w: number; h: number }> | undefined {
  if (!NODE_EDGE_TYPES.has(written.type)) return undefined;
  const spec = arrangedSpec(written, options.region);
  const { positions, transform: tr } = nodeEdgeLayout(spec, contentTopOf(spec, options), options);
  const map = (v: number, o: number) => (tr ? v * tr.scale + o : v);
  return new Map(positions.map((p) => [p.nodeId, { x: map(p.x, tr?.offsetX ?? 0), y: map(p.y, tr?.offsetY ?? 0), w: tr ? p.w * tr.scale : p.w, h: tr ? p.h * tr.scale : p.h }]));
}

/** The "second engine" types paintDiagram dispatches away before the node-edge engine (its early returns
 *  below — tests/figure-marks-858 checks the two lists agree). */
export const SECOND_ENGINE_TYPES: ReadonlySet<string> = new Set(["sequence", "timeline", "quadrant", "pie", "gantt", "journey", "xychart", "scatter", "radar", "kpi"]);
const NODE_EDGE_TYPES = { has: (t: string) => !SECOND_ENGINE_TYPES.has(t) };

export function paintDiagram(
  t: DrawTarget,
  written: DiagramSpec,
  options: PaintOptions = {},
): void {
  const spec = arrangedSpec(written, options.region);
  const theme = options.theme ?? DEFAULT_THEME;
  const useHeaderBar = options.useHeaderBar ?? true;
  const ds = theme.diagram_style;
  const fonts = theme.fonts;

  if (ds.slide_bg) {
    t.background(ds.slide_bg);
  }

  // When embedded in a titled slide, the diagram draws no title of its own.
  const title = options.omitTitle ? undefined : spec.title;

  const contentTop = contentTopOf(spec, options);
  if (useHeaderBar && title) {
    paintHeaderBar(t, title, theme);
  } else if (title) {
    t.text(
      [{ text: title, fontSize: ds.title_font_size, fontFace: fonts.heading, color: ds.title_font_color, bold: ds.title_font_bold }],
      { x: 0.5, y: 0.15, w: 10, h: 0.45 },
      { align: "left" },
    );
  }

  // "Second engines": non node-edge layouts (temporal / chart / matrix). Each
  // computes its own layout + bbox, then paints inside a single fitted group.
  // The region size, for the layouts that arrange themselves in it so the fit keeps their text near full size
  // (sequence #388, kpi #893, xychart / radar #918, pie #957).
  const fit = options.layoutFit ?? (options.region ? { w: options.region.w, h: options.region.h } : undefined);
  if (spec.type === "sequence") {
    const seq = computeSequenceLayout(spec, contentTop, fit);
    paintFitted(t, options, seq.bbox, (dt) => paintSequence(dt, seq, theme));
    return;
  }
  if (spec.type === "timeline") {
    const tl = computeTimelineLayout(spec, contentTop, fit);
    paintFitted(t, options, tl.bbox, (dt) => paintTimeline(dt, tl, theme));
    return;
  }
  if (spec.type === "quadrant") {
    const ql = computeQuadrantLayout(spec, contentTop, fit);
    paintFitted(t, options, ql.bbox, (dt) => paintQuadrant(dt, ql, theme, spec.quadrant));
    return;
  }
  if (spec.type === "pie") {
    const pl = computePieLayout(spec, contentTop, fit, theme.figure?.series);
    paintFitted(t, options, pl.bbox, (dt) => paintPie(dt, pl, theme));
    return;
  }
  if (spec.type === "gantt") {
    const gl = computeGanttLayout(spec, contentTop, ganttColors(theme.figure?.series), fit);
    paintFitted(t, options, gl.bbox, (dt) => paintGantt(dt, gl, theme));
    return;
  }
  if (spec.type === "journey") {
    const jl = computeJourneyLayout(spec, contentTop, fit);
    paintFitted(t, options, jl.bbox, (dt) => paintJourney(dt, jl, theme));
    return;
  }
  if (spec.type === "xychart") {
    const xl = computeXychartLayout(spec, contentTop, fit, theme.figure?.series);
    paintFitted(t, options, xl.bbox, (dt) => paintXychart(dt, xl, theme));
    return;
  }
  if (spec.type === "scatter") {
    const sl = computeScatterLayout(spec, contentTop, fit, theme.figure?.series);
    paintFitted(t, options, sl.bbox, (dt) => paintScatter(dt, sl, theme));
    return;
  }
  if (spec.type === "radar") {
    const rl = computeRadarLayout(spec, contentTop, fit, theme.figure?.series);
    paintFitted(t, options, rl.bbox, (dt) => paintRadar(dt, rl, theme));
    return;
  }
  if (spec.type === "kpi") {
    const kl = computeKpiLayout(spec, contentTop, theme, fit);
    paintFitted(t, options, kl.bbox, (dt) => paintKpi(dt, kl, theme));
    return;
  }

  const { positions, laneInfos, transform } = nodeEdgeLayout(spec, contentTop, options);
  // A nested diagram (#268) brings its frames with the boxes, and its own lines.
  const nested = isNested(spec);
  const boxNodes = nested ? spec.nodes.filter((n) => !isFrameNode(spec, n)) : spec.nodes;
  const nodeMap = new Map(boxNodes.map((n) => [n.id, n]));
  const boxPositions = positions.filter((p) => nodeMap.has(p.nodeId));
  const posMap = new Map(positions.map((p) => [p.nodeId, p]));
  const layoutScale = positions.length > 0 ? positions[0].scale : 1.0;
  const drawScale = transform?.scale ?? 1;
  const textScale = options.plainText ? 1 : nodeTextScale(boxNodes, positions, (n) => resolveNodeStyle(spec, n, theme), drawScale, options.region?.textPt);

  // Confine to a region (diagram-beside-text): scale+translate every draw call.
  // Title/background were already drawn (or omitted) on the untransformed target.
  const dt: DrawTarget = transform ? new TransformedTarget(t, transform.scale, transform.offsetX, transform.offsetY) : t;

  const nodeShapeMap = new Map<string, string>();
  for (const n of spec.nodes) nodeShapeMap.set(n.id, n.shape);

  // Wrap the whole node-edge diagram in ONE top-level group so it exports as a
  // single PowerPoint object; each node/edge/bus below is a grabbable sub-group.
  dt.beginGroup();

  const laneMarks = paintSwimlanes(dt, laneInfos, spec.direction, contentTop, theme);

  const { boxes: groupBboxes, names: groupNames } = paintGroupZones(dt, spec, posMap, theme, layoutScale, Math.max(1, Math.min(textScale, EDGE_TEXT_PT / (ds.group_label_font_size * layoutScale * drawScale))), !!options.region?.arranged);


  for (const pos of positions) {
    const node = nodeMap.get(pos.nodeId);
    if (!node) continue;

    // A node = its box + label (+ class compartments) as one sub-group.
    dt.beginGroup();
    paintShape(dt, node, pos, resolveNodeStyle(spec, node, theme), theme, layoutScale, textScale);
    dt.endGroup();
  }

  // Connectors
  const isFlowchart = spec.type === "flowchart";
  const direction = spec.direction;
  const layers = assignLayers(spec);
  const { fwd } = buildAdjacency(spec);
  const backEdges = findBackEdges(fwd, spec.nodes.map((n) => n.id));

  const nodeToGroup = new Map<string, string | undefined>();
  for (const n of spec.nodes) nodeToGroup.set(n.id, n.group);

  const drawnLines: Segment[] = [];
  const busHandled = new Set<string>();
  const fanoutCandidates = new Map<string, typeof spec.edges>();
  const faninCandidates = new Map<string, typeof spec.edges>();

  for (const edge of spec.edges) {
    if (isBackEdge(backEdges, edge.from, edge.to)) continue;
    if (!fanoutCandidates.has(edge.from)) fanoutCandidates.set(edge.from, []);
    fanoutCandidates.get(edge.from)!.push(edge);
    if (!faninCandidates.has(edge.to)) faninCandidates.set(edge.to, []);
    faninCandidates.get(edge.to)!.push(edge);
  }

  function isAutoMergeable(edges: typeof spec.edges): boolean {
    if (nested || edges.length < 3) return false;
    if (edges.some((e) => e.label)) return false;
    return true;
  }

  for (const [srcId, edges] of fanoutCandidates) {
    if (!isAutoMergeable(edges)) continue;
    if (edges.some((e) => busHandled.has(`${e.from}->${e.to}`))) continue;
    dt.beginGroup();
    const h = paintFanOutBus(dt, srcId, edges, posMap, nodeShapeMap, direction, isFlowchart, theme, drawnLines);
    dt.endGroup();
    for (const k of h) busHandled.add(k);
  }

  for (const [tgtId, edges] of faninCandidates) {
    const remaining = edges.filter((e) => !busHandled.has(`${e.from}->${e.to}`));
    if (!isAutoMergeable(remaining)) continue;
    dt.beginGroup();
    const h = paintFanInBus(dt, tgtId, remaining, posMap, nodeShapeMap, direction, isFlowchart, theme, drawnLines);
    dt.endGroup();
    for (const k of h) busHandled.add(k);
  }

  const nestedLines = nested ? nestedRoutes(spec, positions) : undefined;
  const portOffsets = computePortOffsets(spec, posMap, layers, backEdges);
  const drawn = { spec, groups: groupBboxes, nodes: boxPositions.flatMap((p) => {
    const n = nodeMap.get(p.nodeId);
    return n && (n.shape === "rect" || n.shape === "rounded_rect") ? [{ x: p.x, y: p.y, w: p.w, h: p.h, fill: resolveNodeStyle(spec, n, theme).fill ?? theme.palette.navy }] : [];
  }) };

  // Route every edge first: a label has to keep clear of the lines drawn after it too (#875).
  const routed = spec.edges.flatMap((edge) => {
    const edgeKey = `${edge.from}->${edge.to}`;
    const fromPos = posMap.get(edge.from);
    const toPos = posMap.get(edge.to);
    if (busHandled.has(edgeKey) || !fromPos || !toPos) return [];
    if (nestedLines) {
      const points = nestedLines.get(edge) ?? [];
      drawnLines.push(...points.slice(1).map((p, i): Segment => [points[i], p]));
      return points.length > 1 ? [{ edge, routeType: "direct", points }] : [];
    }
    const routeType = classifyEdgeRoute(edge.from, edge.to, posMap, layers, nodeToGroup, groupBboxes, direction, backEdges);
    const [autoSrc, autoTgt] = portOffsets.get(edgeKey) ?? [0, 0];
    // A manual srcPort/tgtPort overrides the auto port spread (move the start/end).
    const planned = planEdgeRoute(
      fromPos, toPos,
      nodeShapeMap.get(edge.from) ?? "rect",
      nodeShapeMap.get(edge.to) ?? "rect",
      direction, routeType, edge.style?.srcPort ?? autoSrc, edge.style?.tgtPort ?? autoTgt,
    );
    const points = routeType === "back_edge" ? nearDetour(planned, [...positions.map((p) => [p.x, p.y, p.x + p.w, p.y + p.h] as const), ...groupBboxes.values()], direction) : planned;
    drawnLines.push(...points.slice(1).map((p, i): Segment => [points[i], p]));
    return [{ edge, routeType, points }];
  });
  const edgeFs = scaledFontSize(ds.edge_label_font_size, layoutScale);
  const marks = routed.flatMap(({ edge, points }) => {
    if (points.length < 2) return [];
    const uml = edge.relation ? umlEdgeStyle(edge.relation) : null;
    return [
      ...(edge.srcCard ? [endMarkBox(points, false, CROW_FOOT_REACH[edge.srcCard])] : []),
      ...(edge.tgtCard ? [endMarkBox(points, true, CROW_FOOT_REACH[edge.tgtCard])] : []),
      ...(uml?.marker ? [endMarkBox(points, uml.end === "to", UML_MARKER_REACH)] : []),
    ];
  });
  const labelled = routed.filter((r) => r.edge.label);
  const labels = new Map(placeEdgeLabelsLarge(
    labelled.map((r) => ({ text: r.edge.label ?? "", points: r.points, fontSize: edgeFs })),
    { nodes: boxPositions, lines: drawnLines, marks: [...laneMarks, ...groupNames, ...marks], frames: [...groupBboxes.values()].map(([x, y, x1, y1]) => ({ x, y, w: x1 - x, h: y1 - y })) },
    options.plainText ? 1 : EDGE_TEXT_PT / (edgeFs * drawScale),
  ).map((l, i) => [labelled[i].edge, l]));

  for (const { edge, routeType, points } of routed) {
    const es: Partial<EdgeStyle> = edge.style ?? {};
    const color = chosenColor(es.color) ?? ds.edge_color;
    const width = es.width ?? ds.edge_width;
    const arrow = isFlowchart ? (es.arrow ?? true) : false;
    const dash = es.dash ?? false;

    // A UML relation (class diagrams) swaps the plain arrow for a triangle/diamond
    // end-marker; an ER relation (srcCard/tgtCard) draws crow's-foot ends and no
    // arrow; otherwise a normal flowchart arrow.
    const er = edge.srcCard !== undefined || edge.tgtCard !== undefined;
    const uml = edge.relation ? umlEdgeStyle(edge.relation) : null;
    const edgeArrow = er ? false : uml ? uml.endArrow : arrow;
    const edgeDash = (uml?.dash ?? false) || dash;
    // An edge = its line + end markers + label as one sub-group.
    dt.beginGroup();
    paintPath(dt, points, {
      color,
      width,
      arrow: routeType === "back_edge" ? true : edgeArrow,
      dash: routeType === "back_edge" ? true : edgeDash,
    });
    if (er) {
      if (edge.srcCard) paintCrowFoot(dt, points, false, edge.srcCard, color, width);
      if (edge.tgtCard) paintCrowFoot(dt, points, true, edge.tgtCard, color, width);
    } else if (uml?.marker) {
      paintUmlMarker(dt, points, uml.end, uml.marker, uml.filled, color, width);
    }

    const label = labels.get(edge);
    if (label) {
      const { box } = label;
      const ink = labelInk(es.color, { x: box.x + box.w / 2, y: box.y + box.h / 2 }, drawn, theme);
      dt.text(label.lines.map((text) => ({ text, fontSize: label.fontSize, fontFace: fonts.body, color: ink, bold: true })), box, { align: "center", tight: true });
    }
    dt.endGroup();
  }

  dt.endGroup(); // close the top-level diagram group
}
