/**
 * layout-block-ooxml.ts — #824 spike: a ```layout block → the native shapes' XML for its bound placeholder
 * (placeholder-filler's export loop). The SAME paintLayoutBlock the preview calls, through the shared
 * PptxGenJS round trip (pptx-writer.paintToShapeXml), then the theme font references resolved to the
 * template's typefaces (diagram-fonts.applyDiagramFonts, #605's rule). Pure logic (R2).
 */
import { paintToShapeXml } from "./pptx-writer";
import { applyDiagramFonts, type DiagramFonts } from "./diagram-fonts";
import { paintLayoutBlock, type LayoutBlockOpts } from "./layout-block-paint";
export { isLayoutBlock } from "./layout-block-parse";

export async function layoutBlockShapeXml(src: string, box: { x: number; y: number; w: number; h: number }, opts: LayoutBlockOpts, fonts?: DiagramFonts): Promise<string> {
  const xml = await paintToShapeXml((t) => { paintLayoutBlock(t, src, box, opts); });
  return fonts ? applyDiagramFonts(xml, fonts) : xml;
}
