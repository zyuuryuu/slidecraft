/**
 * diagram-overlay-transform.ts — how the preview's ```diagram overlay places a diagram that sits in a region
 * (beside body text). Pure, so the agreement with the export is unit-tested (tests/diagram-overlay-region-885).
 *
 * The export paints with `region` (paintDiagram fits the diagram's own bbox into it). The overlay instead passes
 * a FIXED transform built from the committed node positions, so dragging a node does not rescale the whole
 * diagram. Only node-edge diagrams have nodes to drag; for every other type (kpi / pie / radar / timeline …, the
 * painter's "second engines") the overlay passes `region` and lets the painter fit it exactly as the export does.
 */
import type { DiagramSpec } from "../engine/schema";
import { computeLayout } from "../engine/layout-engine";
import { SECOND_ENGINE_TYPES } from "../engine/diagram-painter";
import { fitTransform, type Box, type FigureBox } from "../engine/draw-target";
import type { SvgRenderOptions } from "../engine/svg-writer";
import type { DiagramFonts } from "../engine/diagram-fonts";
import { figureTheme } from "../engine/figure-backdrop";

export type Transform = { scale: number; offsetX: number; offsetY: number };
const IDENTITY: Transform = { scale: 1, offsetX: 0, offsetY: 0 };

/** Region → slide transform from the committed node positions (what the drag handles map through); identity when
 *  there is no region or no node (then nothing is draggable and overlaySvgOptions uses `region`). */
export function overlayBaseTransform(spec: DiagramSpec, region: Box | undefined): Transform {
  if (!region) return IDENTITY;
  const ps = computeLayout(spec);
  if (ps.length === 0) return IDENTITY;
  const bbox = {
    minX: Math.min(...ps.map((p) => p.x)),
    minY: Math.min(...ps.map((p) => p.y)),
    maxX: Math.max(...ps.map((p) => p.x + p.w)),
    maxY: Math.max(...ps.map((p) => p.y + p.h)),
  };
  return fitTransform(bbox, region);
}

/** SVG options for the overlay. `committed` is the spec the fixed transform is taken from (the spec before the live
 *  drag draft); it defaults to `spec`; both in the arrangement the region asks for (arrangedSpec). `backdrop`: the colour behind the figure (figureBackdrop, #874); `themeColors`: the template's (#945). */
export function overlaySvgOptions(spec: DiagramSpec, region: FigureBox | undefined, fonts?: DiagramFonts, committed: DiagramSpec = spec, backdrop?: string, themeColors?: Record<string, string>): SvgRenderOptions {
  const base = { transparent: true, omitTitle: true, fonts, theme: figureTheme(backdrop, themeColors) };
  if (!region) return base;
  // Not a box-and-arrow diagram (pie and timeline have nodes too, #930), or nothing to drag: fit like the export.
  if (SECOND_ENGINE_TYPES.has(committed.type) || computeLayout(committed).length === 0) return { ...base, region };
  return { ...base, region, transform: overlayBaseTransform(committed, region) }; // the transform places it, the region says how large its text is
}
