/**
 * text-inset-css.ts — #966: the space the PPTX keeps between a text box and its text (engine/text-insets.ts) as CSS,
 * so lines break in the preview where they break in PowerPoint. Used with `overflow: visible`: like PowerPoint, text
 * that needs more room than its box spills out of it, instead of losing its last line to the inset.
 */
import type { CSSProperties } from "react";
import { DEFAULT_INSETS, type TextInsets } from "../engine/text-insets";

/** `left`: a wider left inset (inches) that makes room for a heading icon (#400). */
export function insetPadding(insets: TextInsets | undefined, scale: number, left?: number): CSSProperties {
  const i = insets ?? DEFAULT_INSETS;
  const px = (inches: number) => `${inches * scale}px`;
  return { boxSizing: "border-box", paddingTop: px(i.t), paddingRight: px(i.r), paddingBottom: px(i.b), paddingLeft: px(left ?? i.l) };
}
