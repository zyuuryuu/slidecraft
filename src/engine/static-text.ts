/**
 * static-text.ts — how a template's fixed text (a corner "Company Confidential", a cover's "日付 / 部署") flows in its
 * box (pure, R2). #987: the preview cut it at the box and wrapped it by whatever typeface it inherited, so half of a
 * confidentiality mark could vanish while PowerPoint showed all of it.
 *
 * PowerPoint's rules: text spills out of its box unless <a:bodyPr> says clip; the box of a one-line label is as high
 * as that line, so the label is one line however wide our substitute typeface draws it.
 */
import { estTextWidth } from "./draw-target";
import type { Spin } from "./ooxml-geom";
import { textInsets } from "./text-insets";

const PT_PER_IN = 72;
const LINE_FACTOR = 1.2;
/** A substitute typeface is at most about this much wider than the real one; text longer than that really wraps. */
const FONT_SLACK = 1.5;

export interface StaticTextFlow {
  /** The typefaces the shape itself names (raw, a theme token included). Absent = the slide's body typeface. */
  latin?: string;
  ea?: string;
  /** The shape asks for its text to be cut at the box. */
  clip?: boolean;
  /** One line in PowerPoint: never wrap it. */
  oneLine?: boolean;
}

/** `sp` = the shape's normalized XML; `box` = its size on the slide (inches) and the text's size (points). */
export function staticTextFlow(sp: string, text: string, box: { w: number; h: number; fontSize: number }): StaticTextFlow {
  const bodyPr = sp.match(/<a:bodyPr\b[^>]*>/)?.[0] ?? "";
  const attr = (name: string) => bodyPr.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1];
  const { t, b } = textInsets(sp);

  const linePt = box.fontSize * LINE_FACTOR;
  const roomPt = (box.h - t - b) * PT_PER_IN;
  const lineHigh = roomPt < 2 * linePt;
  const nearlyFits = /<a:spAutoFit\b/.test(sp) || estTextWidth(text, box.fontSize) <= box.w * PT_PER_IN * FONT_SLACK;

  const face = (tag: string) => sp.match(new RegExp(`<a:${tag}\\b[^>]*\\btypeface="([^"]+)"`))?.[1];
  const latin = face("latin");
  const ea = face("ea");
  return {
    ...(latin ? { latin } : {}),
    ...(ea ? { ea } : {}),
    ...([attr("vertOverflow"), attr("horzOverflow")].some((v) => v === "clip" || v === "ellipsis") ? { clip: true } : {}),
    ...(attr("wrap") === "none" || (lineHigh && nearlyFits) ? { oneLine: true } : {}),
  };
}

/** #1119: how many degrees (clockwise) the text is turned on the slide. It turns with its shape and by <a:bodyPr rot>,
 *  is never mirrored (an upside-down shape turns it by 180°), and stays level when the shape says upright. */
export function textAngle(sp: string, spin: Spin): number {
  const bodyPr = sp.match(/<a:bodyPr\b[^>]*>/)?.[0] ?? "";
  if (/\bupright="(?:1|true)"/.test(bodyPr)) return 0;
  const own = +(bodyPr.match(/\brot="(-?\d+)"/)?.[1] ?? 0) / 60000;
  return (((spin.rot + own + (spin.flipV ? 180 : 0)) % 360) + 360) % 360;
}
