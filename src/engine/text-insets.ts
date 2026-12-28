/**
 * text-insets.ts — #966: the space PowerPoint keeps between a text box's edge and its text (<a:bodyPr> lIns / tIns /
 * rIns / bIns, in inches). The PPTX carries it on its own, so only the preview has to add it; without it a heading
 * that fits one line on screen wraps in PowerPoint. Pure (R2).
 */
const EMU_PER_IN = 914400;

export interface TextInsets { l: number; t: number; r: number; b: number }

/** What an absent attribute means (ECMA-376 §21.1.2.1.1). */
export const DEFAULT_INSETS: Readonly<TextInsets> = { l: 0.1, t: 0.05, r: 0.1, b: 0.05 };

/** The insets a shape's own <a:bodyPr> states. */
function statedInsets(shapeXml: string): Partial<TextInsets> {
  const tag = shapeXml.match(/<a:bodyPr\b[^>]*>/)?.[0] ?? "";
  const out: Partial<TextInsets> = {};
  for (const side of ["l", "t", "r", "b"] as const) {
    const raw = tag.match(new RegExp(`\\s${side}Ins="(-?\\d+)"`))?.[1];
    if (raw !== undefined) out[side] = Number(raw) / EMU_PER_IN;
  }
  return out;
}

/** A shape's insets: its own, then `inherited` (the master placeholder's), then the defaults. */
export function textInsets(shapeXml: string, inherited: Readonly<TextInsets> = DEFAULT_INSETS): TextInsets {
  return { ...inherited, ...statedInsets(shapeXml) };
}

/** The height (inch) a box keeps free above and below its text: the template's own insets, else the defaults. The one
 *  value every "does the text fit" estimate takes off a body box (R8). */
export const insetHeightIn = ({ insets = DEFAULT_INSETS }: { insets?: Readonly<TextInsets> }): number => insets.t + insets.b;

/** The width (inch) the insets take beyond the 0.1in a side that measureLines already allows. A box with smaller insets
 *  keeps that allowance as a margin for fonts wider than the estimate. */
export const extraInsetWidthIn = ({ insets = DEFAULT_INSETS }: { insets?: Readonly<TextInsets> }): number =>
  Math.max(0, insets.l + insets.r - DEFAULT_INSETS.l - DEFAULT_INSETS.r);
