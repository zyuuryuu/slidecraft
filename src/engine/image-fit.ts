/**
 * image-fit.ts — how a picture's aspect meets its box. On its own, below visual-placement (which re-exports it), so
 * that the layout-block painter can use it without importing the placement of figures. Pure (R2).
 */
import type { ImageRect } from "./slide-schema";

/** The PPTX picture geometry for an image dropped in `box` (inches): the actual <p:pic> rect plus an
 *  optional crop (srcRect, fractions in 1/1000 %). PowerPoint's blipFill STRETCHES to the pic rect, so
 *  we do the aspect math here — matching the browser's object-fit so preview == export (WYSIWYG):
 *   • aspect unknown or already == box → fill the box (no distortion, no crop);
 *   • cover → fill the box, crop the overflow via srcRect;
 *   • contain → shrink the pic to fit inside the box, centered (letterbox), no crop. Pure. */
export function fitImageInBox(
  box: ImageRect,
  fit: "contain" | "cover" | undefined,
  aspect: number | undefined,
): { rect: ImageRect; srcRect?: { l: number; t: number; r: number; b: number } } {
  if (!aspect || aspect <= 0 || box.w <= 0 || box.h <= 0) return { rect: box };
  const boxAr = box.w / box.h;
  if (Math.abs(boxAr - aspect) < 1e-4) return { rect: box }; // aspect-locked: box already matches
  if (fit === "cover") {
    if (aspect > boxAr) {
      const c = Math.round(((1 - boxAr / aspect) / 2) * 100000); // wider → crop left+right
      return { rect: box, srcRect: { l: c, t: 0, r: c, b: 0 } };
    }
    const c = Math.round(((1 - aspect / boxAr) / 2) * 100000); // taller → crop top+bottom
    return { rect: box, srcRect: { l: 0, t: c, r: 0, b: c } };
  }
  // contain (default): letterbox inside the box.
  if (aspect > boxAr) {
    const h = box.w / aspect; // width-bound
    return { rect: { x: box.x, y: box.y + (box.h - h) / 2, w: box.w, h } };
  }
  const w = box.h * aspect; // height-bound
  return { rect: { x: box.x + (box.w - w) / 2, y: box.y, w, h: box.h } };
}

/** 16:9 slide size in inches (12192000×6858000 EMU). */
export const SLIDE_IN = { w: 12192000 / 914400, h: 6858000 / 914400 };
