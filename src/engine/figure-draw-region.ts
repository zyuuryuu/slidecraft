/**
 * figure-draw-region.ts — #917: the box (inches) one placed diagram is DRAWN in, or undefined for the full slide
 * at its own coordinates. The ONE judgment the export, the preview, the marks and deck-diagnostics share (R8).
 *
 * A diagram beside text or another figure is confined to its placeholder. A SOLO diagram (the slide's only
 * content) is laid out in full-slide coordinates, which assume a title across the top and nothing else; on a
 * template whose title sits in a left band that layout runs into the band. So a solo diagram keeps its
 * full-slide layout only while that layout stays inside the body frame; otherwise it is moved into the frame,
 * shrunk if needed and never enlarged. On a template that sets its body text roomy (the bundled ones except the
 * dense handout) a small one is enlarged to use the frame, until its largest text reaches the body text's size
 * or it fills the frame — company templates keep the size they always had. No body frame on the layout → full slide, as before (never dropped).
 *
 * Pure (R2).
 */
import type { DiagramSpec } from "./schema";
import type { FigureBlock } from "./slide-schema";
import { FIT_PAD, type Box, type FigureBox } from "./draw-target";
import { nodeTextPt } from "./figure-text";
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
import { baseLineFactor } from "./list-indent";
import { paintedExtent } from "./figure-painted-extent";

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

/** The types whose size is their own choice of plot area, not a row of boxes: enlarging them only thickens bars. */
const CHARTS: ReadonlySet<string> = new Set(["pie", "xychart", "scatter", "radar", "kpi"]);
export const isChartSpec = (spec: DiagramSpec): boolean => CHARTS.has(spec.type);
/** The types that arrange themselves in the box they get (bars, rows and columns follow its size, #1097). A solo one is
 *  laid out in the body frame itself; only sequence and box-and-line figures have a size of their own to keep. */
export const SELF_ARRANGING: ReadonlySet<string> = new Set([...CHARTS, "gantt", "journey", "timeline", "quadrant"]);
const MIN_ENLARGE = 1.05; // less than this is not visible

/** The region that draws a box-and-line diagram as large as `frame` allows, centred, with its largest text at most
 *  `maxPt`; undefined for a chart. Everything painted (group zones, edge labels, detours), not only the node boxes,
 *  stays in the frame. `paintedH` = the height it then covers. */
export function cappedDiagramRegion(spec: DiagramSpec, frame: Box, maxPt: number): { region: Box; scale: number; paintedH: number } | undefined {
  const b = isChartSpec(spec) ? undefined : diagramExtent(spec);
  const p = b && paintedExtent(spec);
  if (!b || !p || !(p.maxFontPt > 0)) return undefined;
  const pw = p.maxX - p.minX, ph = p.maxY - p.minY;
  const k = Math.min((frame.w - 2 * FIT_PAD) / pw, (frame.h - 2 * FIT_PAD) / ph, maxPt / p.maxFontPt);
  if (!(k > 0)) return undefined;
  // fitTransform puts the node bounds `b` FIT_PAD inside the region; place it so that the painted bounds are centred.
  const region = {
    x: frame.x + (frame.w - pw * k) / 2 + (b.minX - p.minX) * k - FIT_PAD,
    y: frame.y + (frame.h - ph * k) / 2 + (b.minY - p.minY) * k - FIT_PAD,
    w: (b.maxX - b.minX) * k + 2 * FIT_PAD,
    h: (b.maxY - b.minY) * k + 2 * FIT_PAD,
  };
  return { region, scale: k, paintedH: ph * k + 2 * FIT_PAD };
}

/** The region that enlarges a small solo diagram in `frame` until its largest text is `maxPt`, or undefined when there
 *  is nothing to gain (a chart, a figure that already fills the frame, text already that large). */
export function enlargedDiagramRegion(spec: DiagramSpec, frame: Box, maxPt: number): Box | undefined {
  const c = cappedDiagramRegion(spec, frame, maxPt);
  return c && c.scale >= MIN_ENLARGE ? c.region : undefined;
}

/** The spec of a figure drawn as native shapes; undefined for any other figure. */
export function nativeDiagramSpec(f: FigureBlock): DiagramSpec | undefined {
  return f.kind === "diagram" ? parseDiagramYaml(f.yaml) : f.kind === "mermaid" ? mermaidToDiagramSpec(f.mermaid) ?? undefined : undefined;
}

/** Where a placed ```diagram / native ```mermaid is drawn (see the module doc). */
export function figureDrawRegion(r: FigureRegion): FigureBox | undefined {
  if (!r.ph) return undefined;
  const textPt = nodeTextPt(r.ph.style.fontSize);
  const box = drawBox(r, r.ph);
  return box && { ...box, textPt };
}

function drawBox(r: FigureRegion, ph: NonNullable<FigureRegion["ph"]>): Box | undefined {
  const { x, y, w, h } = ph.style;
  const frame = { x, y, w, h };
  if (!r.solo) return frame;
  const spec = nativeDiagramSpec(r.figure);
  if (!spec) return undefined;
  if (SELF_ARRANGING.has(spec.type)) return frame;
  const roomy = baseLineFactor(ph.style.levelSpacing) > 1; // the same mark body-balance reads (#977)
  return (roomy ? enlargedDiagramRegion(spec, frame, ph.style.fontSize) : undefined) ?? soloDiagramRegion(spec, frame);
}
