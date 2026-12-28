/**
 * layout-block-ooxml.ts — #824 spike: a ```layout block → the native shapes' XML for its bound placeholder
 * (placeholder-filler's export loop). The SAME paintLayoutBlock the preview calls, through the shared
 * PptxGenJS round trip (pptx-writer.paintToShapeXml), then the theme font references resolved to the
 * template's typefaces (diagram-fonts.applyDiagramFonts, #605's rule). Pure logic (R2).
 */
import { paintToShapeXmlWithImages } from "./pptx-writer";
import type { ImageOpts } from "./draw-target";
import { applyDiagramFonts, type DiagramFonts } from "./diagram-fonts";
import { paintLayoutBlock, type LayoutBlockOpts } from "./layout-block-paint";
import { finishNativePaths } from "./pptx-path";
import { SchemeRefs } from "./layout-block-color";
export { isLayoutBlock } from "./layout-block-parse";

/** Give every custGeom outline round caps/joins (lucide line icons rely on them — a zero-length segment
 *  is a dot only with a round cap). PptxGenJS cannot write `cap="rnd"`; every custGeom whose line has no cap yet is
 *  an icon outline (finishNativePaths has given a drawing's shapes theirs), so all of them get it. */
export function roundCustGeomLines(xml: string): string {
  return xml.replace(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?<a:custGeom>[\s\S]*?<\/p:sp>/g, (sp) =>
    sp.replace(/<a:ln w="(\d+)">([\s\S]*?)<\/a:ln>/, '<a:ln w="$1" cap="rnd">$2<a:round/></a:ln>'));
}

/** #928: state the paragraph settings the lines were estimated by, so an inherited default (a company template's
 *  `hangingPunct="1"`) cannot wrap the text another way: Japanese line-break rules on, no break inside an English
 *  word, punctuation not hung past the edge. */
export const withLineBreakRules = (xml: string): string =>
  xml.replace(/<a:pPr\b(?![^>]*\bhangingPunct=)([^>]*?)(\/?)>/g, '<a:pPr$1 eaLnBrk="1" latinLnBrk="0" hangingPunct="0"$2>');

/** One `<a:pPr>` per paragraph, before its first run. PptxGenJS repeats it in front of every run of the same paragraph;
 *  the schema (CT_TextParagraph) allows one, at the start, so PowerPoint may offer to repair the file. */
export const singleParagraphProps = (xml: string): string =>
  xml.replace(/(<\/a:r>(?:<a:br\/>)?)<a:pPr\b[^>]*?(?:\/>|>[\s\S]*?<\/a:pPr>)(?=<a:r>)/g, "$1");

/** The bullet of a list line in PowerPoint's usual bullet font: the one inherited may lack the mark (an empty box). */
const withBulletFont = (xml: string): string => xml.replace(/<a:buChar /g, '<a:buFont typeface="Arial"/><a:buChar ');

const EMU = (inches: number) => Math.round(inches * 914400);
const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The token a picture's relationship id stands in until the slide assigns one (placeholder-filler). */
export const imageRidToken = (n: number) => `__LBIMG${n}__`;

/** #856: one `<p:pic>` (same shape as slide-figure-ooxml.imagePicXml, plus roundRect/ellipse geometry). */
function picXml(n: number, im: { box: { x: number; y: number; w: number; h: number } } & ImageOpts): string {
  const c = im.srcRect;
  const src = c ? `<a:srcRect${c.l ? ` l="${c.l}"` : ""}${c.t ? ` t="${c.t}"` : ""}${c.r ? ` r="${c.r}"` : ""}${c.b ? ` b="${c.b}"` : ""}/>` : "";
  const b = im.box;
  const adj = im.geom === "roundRect" && im.radius ? Math.min(50000, Math.round((im.radius / Math.min(b.w, b.h)) * 100000)) : 0;
  const geom = im.geom === "ellipse" ? `<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>`
    : adj ? `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${adj}"/></a:avLst></a:prstGeom>` : `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`;
  return `<p:pic><p:nvPicPr><p:cNvPr id="1" name="Image"${im.alt ? ` descr="${escAttr(im.alt)}"` : ""}/><p:cNvPicPr/><p:nvPr/></p:nvPicPr>`
    + `<p:blipFill><a:blip r:embed="${imageRidToken(n)}"/>${src}<a:stretch><a:fillRect/></a:stretch></p:blipFill>`
    + `<p:spPr><a:xfrm><a:off x="${EMU(b.x)}" y="${EMU(b.y)}"/><a:ext cx="${EMU(b.w)}" cy="${EMU(b.h)}"/></a:xfrm>${geom}</p:spPr></p:pic>`;
}

/** The block's shapes, plus the pictures it embeds (#856): each `<p:pic>` references imageRidToken(i) —
 *  the slide assigns the real relationship id and writes images[i].src as its media. */
export async function layoutBlockShapeXml(src: string, box: { x: number; y: number; w: number; h: number }, opts: LayoutBlockOpts, fonts?: DiagramFonts): Promise<{ xml: string; images: string[] }> {
  const refs = new SchemeRefs(); // ADR-0044 D0: colours leave as theme references (#880)
  const r = await paintToShapeXmlWithImages((t) => { paintLayoutBlock(t, src, box, { ...opts, fonts, schemeRefs: refs }); });
  let xml = roundCustGeomLines(finishNativePaths(refs.apply(r.xml))).replace(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?name="SlideCraftImage-(\d+)"[\s\S]*?<\/p:sp>/g, (_m, n: string) => picXml(Number(n), r.images[Number(n)]));
  xml = withBulletFont(withLineBreakRules(singleParagraphProps(xml)));
  if (fonts) xml = applyDiagramFonts(xml, fonts);
  return { xml, images: r.images.map((im) => im.src) };
}
