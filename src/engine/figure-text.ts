/**
 * figure-text.ts — how large the text inside a figure is on the slide (#1097).
 *
 * The chart and calendar engines write their text at 9-11pt in "layout inches" and are then fitted into a box. A box
 * is therefore laid out as if it were smaller (`textRoom`), and the fit draws the result TEXT_SCALE times larger: the
 * text, its rows and its margins grow together, so no width estimate has to know about it. The axis texts end at 12pt,
 * PowerPoint's own size for the text of a new chart. A figure that needs more room than that gives up the enlargement
 * first (chartLayoutSize).
 *
 * Pure (R2).
 */
import { FIT_PAD } from "./draw-target";

/** 9pt, the size of axis labels in the layouts, is drawn at 12pt. */
export const TEXT_SCALE = 4 / 3;

/** The enlargement of a bar or line chart beside text of `textPt` (the region's, nodeTextPt): its names and numbers come
 *  to about 0.8 of that text, and never below the 12pt above. */
export const chartTextScale = (textPt?: number): number => Math.max(TEXT_SCALE, (0.8 * (textPt ?? 0)) / 9);

/** The size a box-and-line figure's labels are raised to where their boxes allow it: the slide's body text within these
 *  limits (18pt is PowerPoint's own text in a new shape), 16pt when the body size is not known. */
export const NODE_TEXT_PT = 16;
export const nodeTextPt = (bodyPt: number): number => Math.min(18, Math.max(14, bodyPt));
/** The same for its line labels and group names. */
export const EDGE_TEXT_PT = 12;
/** The names of lanes head whole rows or columns. */
export const LANE_TEXT_PT = 14;

/** Height of one line of text in em, for "does it fit" checks: Japanese typefaces need more than Latin ones. */
export const TEXT_LINE_EM = 1.4;

/** The size to lay a figure out in so that fitTransform draws it `scale` times larger in a region of size `fit`. */
export function textRoom(fit: { w: number; h: number }, scale = TEXT_SCALE): { w: number; h: number } {
  const side = (v: number) => Math.max(0.1, v - 2 * FIT_PAD) / scale + 2 * FIT_PAD;
  return { w: side(fit.w), h: side(fit.h) };
}
