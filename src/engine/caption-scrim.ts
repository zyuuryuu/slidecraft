/**
 * caption-scrim.ts — #715 所見 2: a semi-transparent band (a "scrim": a translucent rectangle laid between a photo and
 * the text on it so the text stays legible) behind the caption of an image-structure slide.
 *
 * Campaign's `Image.FullBleed+1Caption` puts its caption (canvas-coloured text) over a `{behind=1}` backdrop photo.
 * #672 darkened the LAYOUT's <p:bg>, but the backdrop is painted backmost on the SLIDE and covers it, and a layout
 * shape would sit under the photo too — so a bright photo still washes the caption out. The band is therefore a
 * SLIDE shape, painted right after the backdrop and before the placeholders.
 *
 * Scope (do-no-harm): only a layout of the "image" role (template-catalog's layoutRole — the Image.* family that
 * slide-role-regions' `visual.role === "image"` selects; shipped only by Campaign), only with a backdrop, only behind
 * a text placeholder that has content, and only when the layout declares a solid background — the dark ground #672
 * already checked the caption against. Every other slide and template gets no band (byte-identical output).
 *
 * The ONE decision the export (placeholder-filler) and the preview (SlidePreview) both read (R8). Pure logic (R2).
 */
import type { LayoutInfo } from "./template-loader";
import { layoutRole, placeholderRole } from "./template-catalog";

/** Opacity of the band. With Campaign's titleText (1F1E1C) over a pure white photo this composites to ≈#636261,
 *  ≈5.5:1 against the canvas-coloured caption (WCAG 1.4.3 needs 4.5:1) — tests/caption-scrim-715.test.ts. */
export const CAPTION_SCRIM_ALPHA = 0.7;

export interface CaptionScrim {
  box: { x: number; y: number; w: number; h: number }; // inches — the caption placeholder's own box
  color: string; // hex, no # — the layout's solid background
  alpha: number; // 0..1
}

/** The bands to draw on a slide of `layout`. `hasBehind`: the slide has a `{behind=1}` backdrop image.
 *  `filled(idx)`: the placeholder receives content (the caller's binding — export and preview bind identically). */
export function captionScrims(
  layout: Pick<LayoutInfo, "name" | "placeholders" | "background">,
  hasBehind: boolean,
  filled: (idx: string) => boolean,
): CaptionScrim[] {
  if (!hasBehind || !layout.background || layoutRole(layout.name) !== "image") return [];
  return layout.placeholders
    .filter((ph) => placeholderRole(ph) !== "picture" && filled(ph.idx))
    .map((ph) => ({ box: { x: ph.style.x, y: ph.style.y, w: ph.style.w, h: ph.style.h }, color: layout.background!.toUpperCase(), alpha: CAPTION_SCRIM_ALPHA }));
}

const EMU = (inches: number) => Math.round(inches * 914400);

/** The band as a borderless, text-less slide rectangle. */
export function captionScrimXml(shapeId: number, s: CaptionScrim): string {
  return `<p:sp>`
    + `<p:nvSpPr><p:cNvPr id="${shapeId}" name="CaptionScrim"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>`
    + `<p:spPr><a:xfrm><a:off x="${EMU(s.box.x)}" y="${EMU(s.box.y)}"/><a:ext cx="${EMU(s.box.w)}" cy="${EMU(s.box.h)}"/></a:xfrm>`
    + `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`
    + `<a:solidFill><a:srgbClr val="${s.color}"><a:alpha val="${Math.round(s.alpha * 100000)}"/></a:srgbClr></a:solidFill>`
    + `<a:ln><a:noFill/></a:ln></p:spPr>`
    + `</p:sp>`;
}
