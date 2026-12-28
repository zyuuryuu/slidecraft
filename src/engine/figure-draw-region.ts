/**
 * figure-draw-region.ts — #917: the box (inches) one placed diagram is DRAWN in, or undefined for the full slide
 * at its own coordinates. The ONE judgment the export, the preview, the marks and deck-diagnostics share (R8).
 *
 * A diagram beside text or another figure is confined to its placeholder. A SOLO diagram (the slide's only
 * content) is laid out in full-slide coordinates, which assume a title across the top and nothing else; on a
 * template whose title sits in a left band that layout runs into the band. So a solo diagram keeps its
 * full-slide layout only while that layout stays inside the body frame; otherwise it is moved into the frame,
 * shrunk if needed and never enlarged. No body frame on the layout → full slide, as before (never dropped).
 *
 * Pure (R2).
 */
import type { DiagramSpec } from "./schema";
import { FIT_PAD, type Box } from "./draw-target";
import type { FigureRegion } from "./visual-placement";
import { nodeEdgeLayout } from "./diagram-painter";
import { parseDiagramYaml } from "./diagram-node-shrink";
import { mermaidToDiagramSpec } from "./mermaid-to-diagram";
import { computeSequenceLayout } from "./diagram-sequence";
import { computeTimelineLayout } from "./diagram-timeline";
import { computeQuadrantLayout } from "./diagram-quadrant";
import { computePieLayout } from "./diagram-pie";
import { computeGanttLayout } from "./diagram-gantt";
import { computeJourneyLayout } from "./diagram-journey";
import { computeXychartLayout } from "./diagram-xychart";
import { computeScatterLayout } from "./diagram-scatter";
import { computeRadarLayout } from "./diagram-radar";
import { computeKpiLayout } from "./diagram-kpi";
import { DEFAULT_THEME } from "./theme";

type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

const CONTENT_TOP = 0.8; // paintDiagram's start line for an embedded figure (omitTitle)
const TOLERANCE = 0.05; // inches: a figure this close to the frame's edge is not worth moving

const ENGINE_LAYOUTS: Record<string, (spec: DiagramSpec) => { bbox: Bounds }> = {
  sequence: (s) => computeSequenceLayout(s, CONTENT_TOP),
  timeline: (s) => computeTimelineLayout(s, CONTENT_TOP),
  quadrant: (s) => computeQuadrantLayout(s, CONTENT_TOP),
  pie: (s) => computePieLayout(s, CONTENT_TOP),
  gantt: (s) => computeGanttLayout(s, CONTENT_TOP),
  journey: (s) => computeJourneyLayout(s, CONTENT_TOP),
  xychart: (s) => computeXychartLayout(s, CONTENT_TOP),
  scatter: (s) => computeScatterLayout(s, CONTENT_TOP),
  radar: (s) => computeRadarLayout(s, CONTENT_TOP),
  kpi: (s) => computeKpiLayout(s, CONTENT_TOP, DEFAULT_THEME),
};

/** The bounds paintDiagram fits into a region, in full-slide coordinates (undefined = nothing is laid out).
 *  tests/solo-figure-frame-917 checks this against what the painter really does, for every diagram type. */
export function diagramExtent(spec: DiagramSpec): Bounds | undefined {
  const engine = ENGINE_LAYOUTS[spec.type];
  if (engine) return engine(spec).bbox;
  const { positions } = nodeEdgeLayout(spec, CONTENT_TOP, {});
  if (positions.length === 0) return undefined;
  return {
    minX: Math.min(...positions.map((p) => p.x)),
    minY: Math.min(...positions.map((p) => p.y)),
    maxX: Math.max(...positions.map((p) => p.x + p.w)),
    maxY: Math.max(...positions.map((p) => p.y + p.h)),
  };
}

/** The region for a solo diagram whose frame is `frame`: undefined while its full-slide layout fits, else the
 *  centre part of the frame, cut to the figure's own size so that the fit never enlarges it. */
export function soloDiagramRegion(spec: DiagramSpec, frame: Box): Box | undefined {
  const b = diagramExtent(spec);
  if (!b) return undefined;
  const inside = b.minX >= frame.x - TOLERANCE && b.minY >= frame.y - TOLERANCE
    && b.maxX <= frame.x + frame.w + TOLERANCE && b.maxY <= frame.y + frame.h + TOLERANCE;
  if (inside) return undefined;
  const w = Math.min(frame.w, b.maxX - b.minX + 2 * FIT_PAD);
  const h = Math.min(frame.h, b.maxY - b.minY + 2 * FIT_PAD);
  return { x: frame.x + (frame.w - w) / 2, y: frame.y + (frame.h - h) / 2, w, h };
}

/** Where a placed ```diagram / native ```mermaid is drawn (see the module doc). */
export function figureDrawRegion(r: FigureRegion): Box | undefined {
  if (!r.ph) return undefined;
  const { x, y, w, h } = r.ph.style;
  const frame = { x, y, w, h };
  if (!r.solo) return frame;
  const f = r.figure;
  const spec = f.kind === "diagram" ? parseDiagramYaml(f.yaml) : f.kind === "mermaid" ? mermaidToDiagramSpec(f.mermaid) : undefined;
  return spec ? soloDiagramRegion(spec, frame) : undefined;
}
