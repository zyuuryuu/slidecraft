/**
 * body-split.ts — 1 つの本文枠を、このスライドだけ「文章の枠」と「図の枠」に分けた layout を作る。
 * `<!-- arrange -->`（body-arrange-layout）と自動の上下置き（body-auto-stack）が同じ形で分ける（R8）。純粋（R2）。
 */
import type { LayoutInfo, PlaceholderInfo } from "./template-loader";
import type { Box } from "./draw-target";
import { withShapeXfrm } from "./ooxml-geom";

const EMU_PER_IN = 914400;
const emu = (b: Box) => ({ x: Math.round(b.x * EMU_PER_IN), y: Math.round(b.y * EMU_PER_IN), cx: Math.round(b.w * EMU_PER_IN), cy: Math.round(b.h * EMU_PER_IN) });

/** 枠を別の位置と大きさに置く（プレビューが読む style と、PPTX の xfrm の両方）。 */
export function placeAt(ph: PlaceholderInfo, box: Box): PlaceholderInfo {
  return { ...ph, style: { ...ph.style, ...box }, shapeXml: withShapeXfrm(ph.shapeXml, emu(box)) };
}

export function splitBody<L extends Pick<LayoutInfo, "placeholders">>(layout: L, body: PlaceholderInfo, text: Box, figure: Box): L {
  // A longer idx sorts after the body (sortByIdx: length first), so the visual's ordinal 2 lands here.
  const taken = new Set(layout.placeholders.map((p) => p.idx));
  let idx = `${body.idx}855`;
  while (taken.has(idx)) idx += "5";
  // resolvedRole pins it as a body whatever its idx / geometry (placeholderRole's ladder would read a short
  // typeless box at an unconventional idx as a strip). It is never drawn as a shape: the visual replaces it.
  const figurePh: PlaceholderInfo = { ...body, idx, name: `${body.name} (図)`, style: { ...body.style, ...figure }, shapeXml: "", resolvedRole: "body" };
  return { ...layout, placeholders: [...layout.placeholders.map((p) => (p === body ? placeAt(p, text) : p)), figurePh] };
}
