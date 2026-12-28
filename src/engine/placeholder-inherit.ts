/**
 * placeholder-inherit.ts — #1091: the text properties a layout placeholder states itself, and the master placeholder it
 * takes the rest from. The slide's shape carries neither (the PPTX lets PowerPoint inherit them), so only the preview
 * has to work them out. Pure (R2).
 */

/** How the text sits in its box. Absent = top, OOXML's default. */
export type TextAnchor = "ctr" | "b";

export interface StatedText {
  bold?: boolean;
  align?: string;
  anchor?: "t" | TextAnchor;
}

/** The master placeholder type a layout placeholder inherits from. A title takes the master's title; anything that is not
 *  chrome (subtitle, picture, object) the master's body, as PowerPoint does. */
export function masterParentType(phType: string): string {
  if (phType === "ctrTitle") return "title";
  return ["title", "dt", "ftr", "sldNum"].includes(phType) ? phType : "body";
}

const block = (sp: string, tag: string): string | undefined =>
  sp.match(new RegExp(`<a:${tag}\\b[^>]*/>|<a:${tag}\\b[\\s\\S]*?</a:${tag}>`))?.[0];

/** What a placeholder states for its first list level: lvl1pPr, else (a box without one) defPPr. Its sample text's own
 *  run and paragraph properties are not read: they stay on the layout and never reach a slide. */
export function statedText(sp: string): StatedText {
  const level = block(sp, "lvl1pPr") ?? block(sp, "defPPr") ?? "";
  const bold = level.match(/<a:defRPr\b[^>]*\bb="(\w+)"/)?.[1];
  const anchor = sp.match(/<a:bodyPr\b[^>]*\banchor="(t|ctr|b)"/)?.[1];
  return {
    bold: bold === undefined ? undefined : bold === "1" || bold === "true",
    align: level.match(/^<a:\w+\b[^>]*\balgn="(\w+)"/)?.[1],
    anchor: anchor as StatedText["anchor"],
  };
}
