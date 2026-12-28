/**
 * text-box-style.ts — a text box as the estimates see it, with the box's own inner margins (text-insets).
 *
 * title-fit.measureLines and text-fit.bodyTextFit take a fixed 0.1in off every side. That is right for deciding where to
 * break a line or split a slide (a little narrow is safe), but a warning made from it says "does not fit" of text that
 * PowerPoint shows inside its box. This gives back the difference to the margins the box really has. Pure (R2).
 */
import type { PlaceholderStyle } from "./template-loader";
import { DEFAULT_INSETS } from "./text-insets";
import { INSET_IN } from "./title-fit";

export function textBoxStyle<S extends Pick<PlaceholderStyle, "w" | "h" | "insets">>(style: S): S {
  const { l, r, t, b } = style.insets ?? DEFAULT_INSETS;
  return { ...style, w: style.w + 2 * INSET_IN - l - r, h: style.h + 2 * INSET_IN - t - b };
}
