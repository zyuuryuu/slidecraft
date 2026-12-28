/**
 * slide-number.ts — #1088: the page number. PowerPoint draws it only when the slide itself has a `type="sldNum"` box with
 * a slidenum field; a box on the layout alone shows nothing. So every slide whose layout has that box gets one — the
 * field, not the digits, so moving slides in PowerPoint renumbers them. Covers get none, and a layout without the box
 * has none by the template's own choice. One judgment for the PPTX, the preview, HTML, PDF and PNG (R8). Pure (R2).
 */
import type { PlaceholderContent } from "./slide-schema";
import type { PlaceholderInfo, TemplateData } from "./template-loader";
import type { LayoutRoleLookup } from "./slide-roles";

/** The number a slide shows, or null for a cover. The template's own first number (firstSlideNum, often 0 so that the
 *  cover is not counted) is what PowerPoint counts from. */
export function slideNumberFor(template: Pick<TemplateData, "presentationXml"> | null | undefined, catalog: LayoutRoleLookup | undefined, layoutName: string, slideIndex: number): number | null {
  if (!template || catalog?.find((e) => e.name === layoutName)?.role === "title") return null;
  const first = template.presentationXml.match(/<p:presentation\b[^>]*\bfirstSlideNum="(\d+)"/)?.[1];
  return (first === undefined ? 1 : Number(first)) + slideIndex;
}

export const isSlideNumberBox = (ph: PlaceholderInfo): boolean => ph.type === "sldNum";

const FIELD = /(<a:fld\b[^>]*\btype="slidenum"[^>]*>(?:(?!<\/a:fld>)[\s\S])*?<a:t>)[^<]*(<\/a:t>)/g;
const PLAIN = `<a:p><a:fld id="{B6F15528-21DE-4FAA-801E-634DDDAF4B2B}" type="slidenum"><a:rPr lang="ja-JP"/><a:t></a:t></a:fld></a:p>`;

/** The box's paragraphs with `n` in the field: the layout's own ones when they hold the field ("- ‹#› -" keeps its
 *  dashes), else just the field. */
function numberParagraphs(ph: PlaceholderInfo, n: number): string {
  const own = ph.shapeXml.match(/<a:p>[\s\S]*<\/a:p>/)?.[0] ?? "";
  const base = /<a:fld\b[^>]*\btype="slidenum"/.test(own) ? own : PLAIN;
  return base.replace(FIELD, `$1${n}$2`);
}

/** The number box to write on the slide. Like every other box it leaves its look to the layout (empty lstStyle). */
export function slideNumberShapeXml(ph: PlaceholderInfo, n: number): string {
  const bodyPr = ph.shapeXml.match(/<a:bodyPr\b[^>]*(?:\/>|>[\s\S]*?<\/a:bodyPr>)/)?.[0] ?? "<a:bodyPr/>";
  return ph.shapeXml.replace(/<p:txBody>[\s\S]*<\/p:txBody>/, () => `<p:txBody>${bodyPr}<a:lstStyle/>${numberParagraphs(ph, n)}</p:txBody>`);
}

/** The same text for the preview. */
export function slideNumberContent(ph: PlaceholderInfo, n: number): PlaceholderContent {
  const paragraphs = numberParagraphs(ph, n).match(/<a:p>[\s\S]*?<\/a:p>/g) ?? [];
  const unescape = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
  return { idx: ph.idx, paragraphs: paragraphs.map((p) => ({ segments: [{ text: unescape([...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join("")) }] })) };
}
