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

/** 本文の枠を `box` に置く。`taken` を渡すと、同じ体裁の枠をもう 1 つ作る。レイアウトに無い番号の枠は、PowerPoint では
 *  マスターの本文の体裁しか受け継がないので、レイアウトの体裁を枠そのものに持たせる（`ownStyle`・placeholder-filler）。 */
export function extraBody(body: PlaceholderInfo, box: Box, taken?: Set<string>): PlaceholderInfo {
  const placed: PlaceholderInfo = { ...placeAt(body, box), resolvedRole: "body" };
  if (!taken) return placed;
  let idx = Number(`${body.idx}860`);
  while (taken.has(String(idx))) idx++;
  taken.add(String(idx));
  const shapeXml = placed.shapeXml.replace(/<p:ph\b[^>]*?(\/?)>/, (_, close) => `<p:ph type="body" idx="${idx}"${close}>`);
  return { ...placed, idx: String(idx), name: `${body.name} (${idx})`, type: "body", shapeXml: withOwnText(shapeXml, body.style), ownStyle: true };
}

const LEVELS = [1, 2, 3, 4, 5];
const LST_STYLE = /<a:lstStyle\s*\/>|<a:lstStyle>[\s\S]*?<\/a:lstStyle>/;
const ptOf = (style: Pick<PlaceholderInfo["style"], "fontSize" | "levelFontSizes">, level: number) => {
  const sizes = [style.fontSize, ...(style.levelFontSizes ?? [])];
  return sizes[Math.min(level, sizes.length) - 1] ?? style.fontSize;
};

/** 枠の `<a:lstStyle>` を `levels`（段ごとの `<a:lvlNpPr>`）に替える。無ければ bodyPr の後に足す。 */
function withLstStyle(shapeXml: string, levels: string[]): string {
  const lst = `<a:lstStyle>${levels.join("")}</a:lstStyle>`;
  return LST_STYLE.test(shapeXml) ? shapeXml.replace(LST_STYLE, lst) : shapeXml.replace(/<a:bodyPr\b[^>]*?(?:\/>|>[\s\S]*?<\/a:bodyPr>)/, (m) => m + lst);
}

/** 段 `n` の `<a:lvlNpPr>`（無ければ空のもの）を、`<a:defRPr>` の開きタグと閉じタグのある形にそろえる。 */
function levelXml(shapeXml: string, n: number): string {
  const lst = shapeXml.match(LST_STYLE)?.[0] ?? "";
  const own = lst.match(new RegExp(`<a:lvl${n}pPr\\b[^>]*?(?:/>|>[\\s\\S]*?</a:lvl${n}pPr>)`))?.[0] ?? `<a:lvl${n}pPr/>`;
  const open = own.replace(/^(<a:lvl\dpPr\b[^>]*?)\/>$/, `$1></a:lvl${n}pPr>`);
  return /<a:defRPr\b/.test(open) ? open.replace(/<a:defRPr\b([^>]*?)\/>/, "<a:defRPr$1></a:defRPr>") : open.replace(`</a:lvl${n}pPr>`, `<a:defRPr></a:defRPr></a:lvl${n}pPr>`);
}

/** 枠の `<a:lstStyle>` に、段ごとの文字の大きさと色を書き足す。元の枠がマスターから受け継いでいた値は、番号の違う枠には
 *  届かない（アプリによって別の枠の値を拾う）。すでに書いてある値は変えない。 */
function withOwnText(shapeXml: string, style: PlaceholderInfo["style"]): string {
  return withLstStyle(shapeXml, LEVELS.map((n) => levelXml(shapeXml, n).replace(/<a:defRPr\b([^>]*)>([\s\S]*?)<\/a:defRPr>/, (_, attrs: string, inner: string) => {
    const sz = /\bsz=/.test(attrs) ? "" : ` sz="${Math.round(ptOf(style, n) * 100)}"`;
    const fill = /<a:(?:solid|grad|no|patt|blip|grp)Fill\b/.test(inner) ? "" : `<a:solidFill><a:srgbClr val="${style.fontColor}"/></a:solidFill>`;
    const at = inner.match(/^\s*<a:ln\b[\s\S]*?(?:<\/a:ln>|\/>)/)?.[0] ?? "";
    return `<a:defRPr${attrs}${sz}>${at}${fill}${inner.slice(at.length)}</a:defRPr>`;
  })));
}

/** 枠の段ごとの文字の大きさを、枠そのものに書く。`inherits` = ほかの体裁はレイアウトから受け継ぐ枠なので、大きさだけを書く。 */
export function withTextSizes(shapeXml: string, sizes: Pick<PlaceholderInfo["style"], "fontSize" | "levelFontSizes">, inherits: boolean): string {
  const sz = (n: number) => `sz="${Math.round(ptOf(sizes, n) * 100)}"`;
  return withLstStyle(shapeXml, LEVELS.map((n) => (inherits
    ? `<a:lvl${n}pPr><a:defRPr ${sz(n)}/></a:lvl${n}pPr>`
    : levelXml(shapeXml, n).replace(/<a:defRPr\b([^>]*)>/, (_, attrs: string) => `<a:defRPr${attrs.replace(/\s*\bsz="[^"]*"/, "")} ${sz(n)}>`))));
}
