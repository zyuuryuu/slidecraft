/**
 * image-mark-snap.ts — #858 stage 3: turn a ROUGH point on a screenshot into an exact `mark:` box.
 *
 * A mark on an image is stored as `x% y% w% h%` of the image AS DRAWN (drawnImage: a `contain` image's
 * real picture area; a `cover` image's visible crop). The pixels, though, are the whole source image. This
 * module maps between the two with the SAME fit math the export and preview draw by (fitImageInBox, R8)
 * and asks image-snap for the UI part under the point. Pure (R2): the MCP layer decodes the pixels.
 */
import type { ImageBlock } from "./slide-schema";
import { fitImageInBox, resolvedImageAspect } from "./visual-placement";
import type { ImageRect } from "./slide-schema";
import { snapAt, type Pixels, type PxBox, type SnapPrefer } from "./image-snap";

/** The visible part of the source image, as fractions of its width / height (1 = whole image). */
export interface ImageWindow { l: number; t: number; w: number; h: number }

/** What of the source image is visible when drawn in `box` (only `cover` crops). */
export function visibleWindow(image: ImageBlock, box: ImageRect): ImageWindow {
  const src = fitImageInBox(box, image.fit, resolvedImageAspect(image)).srcRect;
  if (!src) return { l: 0, t: 0, w: 1, h: 1 };
  const f = (v: number) => v / 100000;
  return { l: f(src.l), t: f(src.t), w: 1 - f(src.l) - f(src.r), h: 1 - f(src.t) - f(src.b) };
}

/** A point given in % of the drawn image → source pixel. */
export function pctToPixel(xPct: number, yPct: number, win: ImageWindow, px: { w: number; h: number }): { x: number; y: number } {
  return { x: (win.l + (xPct / 100) * win.w) * px.w, y: (win.t + (yPct / 100) * win.h) * px.h };
}

/** A source-pixel box → % of the drawn image (clipped to it), rounded to 2 decimals like markLine. */
export function pixelBoxToPct(b: PxBox, win: ImageWindow, px: { w: number; h: number }): { x: number; y: number; w: number; h: number } {
  const toX = (v: number) => Math.min(100, Math.max(0, ((v / px.w - win.l) / win.w) * 100));
  const toY = (v: number) => Math.min(100, Math.max(0, ((v / px.h - win.t) / win.h) * 100));
  const r = (v: number) => Math.round(v * 100) / 100;
  const x0 = toX(b.x), x1 = toX(b.x + b.w), y0 = toY(b.y), y1 = toY(b.y + b.h);
  return { x: r(x0), y: r(y0), w: r(x1 - x0), h: r(y1 - y0) };
}

export type MarkSnap =
  | { box: { x: number; y: number; w: number; h: number }; how: "element" | "element-behind-text" | "content" }
  | { error: string };

/** The exact mark box (in % of the drawn image) for the UI part under the rough point (xPct, yPct). */
export function snapMarkOnImage(
  pixels: Pixels,
  image: ImageBlock,
  box: ImageRect,
  xPct: number,
  yPct: number,
  prefer?: SnapPrefer,
): MarkSnap {
  if (!(xPct >= 0 && xPct <= 100 && yPct >= 0 && yPct <= 100)) return { error: "点は画像の中（0〜100%）で指定します" };
  const win = visibleWindow(image, box);
  const p = pctToPixel(xPct, yPct, win, pixels);
  const r = snapAt(pixels, p.x, p.y, prefer);
  if ("error" in r) return r;
  const pct = pixelBoxToPct(r.box, win, pixels);
  if (pct.w <= 0 || pct.h <= 0) return { error: "吸着した部品が画像の見えている範囲の外です" };
  return { box: pct, how: r.how };
}

/** The box of the ellipse that ENCLOSES `b` (same center, ×√2 — the inscribed ellipse would cut the
 *  part's corners), kept inside the image (0–100%). For circle marks. */
export function circleAround(b: { x: number; y: number; w: number; h: number }): { x: number; y: number; w: number; h: number } {
  const r = (v: number) => Math.round(v * 100) / 100;
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  const hw = (b.w * Math.SQRT2) / 2, hh = (b.h * Math.SQRT2) / 2;
  const x0 = Math.max(0, cx - hw), x1 = Math.min(100, cx + hw), y0 = Math.max(0, cy - hh), y1 = Math.min(100, cy + hh);
  return { x: r(x0), y: r(y0), w: r(x1 - x0), h: r(y1 - y0) };
}
