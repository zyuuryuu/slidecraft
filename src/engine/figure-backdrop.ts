/**
 * figure-backdrop.ts — #874: what colour lies behind a figure on its slide, and the theme the figure is painted with.
 *
 * Text a diagram draws straight on the slide (axis labels, legends, edge labels …) picks dark or white ink from the
 * theme's `slide_bg` (bareTextColor). The painter's theme always said "light", so on a dark template that text
 * vanished. The ONE judgment the export (placeholder-filler) and the preview (SlidePreview) share (R8).
 *
 * Pure (R2).
 */
import type { DecoRect, LayoutInfo } from "./template-loader";
import type { Box } from "./draw-target";
import { SLIDE_W, SLIDE_H } from "./layout-engine";
import { contrastRatio } from "./layout-block-paint";
import { figureColors, withFigureColors } from "./figure-colors";
import { midnightExecutive, type ThemeConfig } from "./theme";

/** The master's part of the page, under every layout (TemplateData / SlideCard props). */
export interface MasterPage {
  masterBgColor: string;
  masterBackgroundImage?: string;
  masterBackgroundGradient?: string;
  masterDecorations?: readonly DecoRect[];
}
type LayoutPage = Pick<LayoutInfo, "background" | "backgroundImage" | "backgroundGradient" | "decorations">;

/** One colour ("#RRGGBB") for a fill: a gradient's stops averaged, else the solid colour. */
function fillColor(solid: string, gradient: string | undefined): string {
  const stops = [...(gradient ?? "").matchAll(/#([0-9a-f]{6})\b/gi)].map((m) => parseInt(m[1], 16));
  if (stops.length === 0) return `#${solid}`;
  const mean = (shift: number) => Math.round(stops.reduce((sum, c) => sum + ((c >> shift) & 255), 0) / stops.length);
  return `#${[16, 8, 0].map((sh) => mean(sh).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

/** A filled panel that lies under the figure: it holds the box's centre and at least half of the box. */
function covers(d: Box, box: Box): boolean {
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  if (cx < d.x || cx > d.x + d.w || cy < d.y || cy > d.y + d.h) return false;
  const w = Math.min(d.x + d.w, box.x + box.w) - Math.max(d.x, box.x);
  const h = Math.min(d.y + d.h, box.y + box.h) - Math.max(d.y, box.y);
  return w * h >= (box.w * box.h) / 2;
}

/**
 * The colour behind a figure drawn in `box` (omitted = the full slide): the topmost layout / master panel under it,
 * else the page background. undefined = a picture (`behind` = the slide's own backmost image), whose colour is unknown.
 */
export function figureBackdrop(page: MasterPage, layout: LayoutPage | undefined, box?: Box, behind?: Box): string | undefined {
  const at = box ?? { x: 0, y: 0, w: SLIDE_W, h: SLIDE_H };
  if (behind && covers(behind, at)) return undefined;
  // Outlined shapes (custGeom) may not fill their box, so only plain panels count.
  const panel = [...(page.masterDecorations ?? []), ...(layout?.decorations ?? [])].reverse().find((d) => !d.path && covers(d, at));
  if (panel) return fillColor(panel.color, panel.gradient);
  // <p:bg> is one fill: a layout that declares any background replaces the master's.
  const own = !!(layout && (layout.background || layout.backgroundImage || layout.backgroundGradient));
  if (own ? layout!.backgroundImage : page.masterBackgroundImage) return undefined;
  return fillColor((own ? layout!.background : undefined) ?? page.masterBgColor, own ? layout!.backgroundGradient : page.masterBackgroundGradient);
}

/** The theme a figure is painted with on `backdrop`: the default one (light page), told the real colour when white
 *  reads better there than the dark ink. A light or unknown backdrop keeps the default page colour. `themeColors`
 *  (TemplateData.themeColors): what the author gave no colour is painted in the template's (#945). */
export function figureTheme(backdrop: string | undefined, themeColors?: Readonly<Record<string, string>>): ThemeConfig {
  const theme = midnightExecutive();
  if (backdrop && contrastRatio("#FFFFFF", backdrop) > contrastRatio(`#${theme.palette.dark_text}`, backdrop)) theme.diagram_style.slide_bg = backdrop;
  return withFigureColors(theme, figureColors(themeColors, backdrop));
}
