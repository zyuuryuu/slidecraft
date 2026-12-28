/**
 * figure-painted-extent.ts — what a diagram really covers when painted at its own full-slide coordinates: the bounds
 * of every shape, line and text box, and its largest text. Read off the ONE painter (paintDiagram) through a
 * recording target, so group zones, edge labels and detours count without a second estimate (R8). Pure (R2).
 */
import type { DiagramSpec } from "./schema";
import type { Box, DrawTarget } from "./draw-target";
import { paintDiagram } from "./diagram-painter";

export interface PaintedExtent { minX: number; minY: number; maxX: number; maxY: number; maxFontPt: number; minFontPt: number }

/** `region`: painted into that box instead (the sizes are then those on the slide). */
export function paintedExtent(spec: DiagramSpec, region?: Box): PaintedExtent | undefined {
  const e: PaintedExtent = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, maxFontPt: 0, minFontPt: Infinity };
  const add = (x: number, y: number, w = 0, h = 0) => {
    e.minX = Math.min(e.minX, x, x + w); e.maxX = Math.max(e.maxX, x, x + w);
    e.minY = Math.min(e.minY, y, y + h); e.maxY = Math.max(e.maxY, y, y + h);
  };
  const target: DrawTarget = {
    background: () => {}, beginGroup: () => {}, endGroup: () => {},
    shape: (_k, b) => add(b.x, b.y, b.w, b.h),
    line: (a, b) => { add(a.x, a.y); add(b.x, b.y); },
    text: (lines, b) => {
      if (!lines.some((l) => l.text.trim())) return;
      add(b.x, b.y, b.w, b.h);
      e.maxFontPt = Math.max(e.maxFontPt, ...lines.map((l) => l.fontSize));
      e.minFontPt = Math.min(e.minFontPt, ...lines.filter((l) => l.text.trim()).map((l) => l.fontSize));
    },
    wedge: (cx, cy, r) => add(cx - r, cy - r, 2 * r, 2 * r),
    path: (segs) => { for (const s of segs) if ("x" in s) add(s.x, s.y); },
  };
  paintDiagram(target, spec, { omitTitle: true, useHeaderBar: false, plainText: true, region });
  return Number.isFinite(e.minX) ? e : undefined;
}
