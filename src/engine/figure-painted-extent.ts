/**
 * figure-painted-extent.ts — what a diagram really covers when painted at its own full-slide coordinates: the bounds
 * of every shape, line and text box, and its largest and smallest text. Read off the ONE painter (paintDiagram) through a
 * recording target, so group zones, edge labels and detours count without a second estimate (R8). Pure (R2).
 */
import type { DiagramSpec } from "./schema";
import { shrinkScale, type DrawTarget, type PaintOptions } from "./draw-target";
import { paintDiagram } from "./diagram-painter";

export interface PaintedExtent { minX: number; minY: number; maxX: number; maxY: number; maxFontPt: number; minFontPt: number;
  /** The smallest name of a node: one long name can be set much smaller than the others (nodeTextFit). */
  minNamePt: number }

const bare = (text: string): string => text.replace(/\s+/g, "");

/** @param options how it is painted; by default at its own coordinates, its text not enlarged. */
export function paintedExtent(spec: DiagramSpec, options: PaintOptions = { omitTitle: true, useHeaderBar: false, plainText: true }): PaintedExtent | undefined {
  const e: PaintedExtent = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity, maxFontPt: 0, minFontPt: Infinity, minNamePt: Infinity };
  const names = new Set(spec.nodes.map((n) => bare(n.label)));
  const add = (x: number, y: number, w = 0, h = 0) => {
    e.minX = Math.min(e.minX, x, x + w); e.maxX = Math.max(e.maxX, x, x + w);
    e.minY = Math.min(e.minY, y, y + h); e.maxY = Math.max(e.maxY, y, y + h);
  };
  const target: DrawTarget = {
    background: () => {}, beginGroup: () => {}, endGroup: () => {},
    shape: (_k, b) => add(b.x, b.y, b.w, b.h),
    line: (a, b) => { add(a.x, a.y); add(b.x, b.y); },
    text: (lines, b, opts) => {
      const shown = lines.filter((l) => l.text.trim()).map((l) => ({ text: l.text, fs: l.fontSize }));
      if (shown.length === 0) return;
      const k = opts.shrink && !opts.wrap ? shrinkScale(shown, b.w * 72) : 1; // what the writers do (#228)
      e.minFontPt = Math.min(e.minFontPt, ...shown.map((l) => l.fs * k));
      const all = bare(shown.map((l) => l.text).join(""));
      for (const l of names.has(all) ? shown : shown.filter((l) => names.has(bare(l.text)))) e.minNamePt = Math.min(e.minNamePt, l.fs * k);
      add(b.x, b.y, b.w, b.h);
      e.maxFontPt = Math.max(e.maxFontPt, ...lines.map((l) => l.fontSize));
    },
    wedge: (cx, cy, r) => add(cx - r, cy - r, 2 * r, 2 * r),
    path: (segs) => { for (const s of segs) if ("x" in s) add(s.x, s.y); },
  };
  paintDiagram(target, spec, options);
  if (!Number.isFinite(e.minNamePt)) e.minNamePt = e.maxFontPt;
  return Number.isFinite(e.minX) ? e : undefined;
}
