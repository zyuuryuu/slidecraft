/**
 * FigureTitleLayer.tsx — the preview half of the #1118 figure headings (a figure's own `title` over it, when the slide
 * holds two or more). The SAME boxes (figureRegions) and painter as the PPTX export, through the shared SVG backend
 * (R8). Renders nothing for a slide without them.
 */
import type { FigureRegion } from "../engine/visual-placement";
import type { Box } from "../engine/draw-target";
import type { DiagramFonts } from "../engine/diagram-fonts";
import { withFontRefs } from "../engine/diagram-fonts";
import { figureTheme } from "../engine/figure-backdrop";
import { paintFigureTitle } from "../engine/figure-title";
import { renderPaintToSvg } from "../engine/svg-writer";

interface Props {
  regions: Iterable<FigureRegion>;
  fonts: DiagramFonts | undefined;
  themeColors: Record<string, string> | undefined;
  backdropOf: (frame?: Box) => string | undefined;
}

export default function FigureTitleLayer({ regions, fonts, themeColors, backdropOf }: Props) {
  const titled = [...regions].flatMap((r) => (r.title && r.ph ? [{ title: r.title, frame: r.ph.style }] : []));
  if (titled.length === 0) return null;
  const svg = renderPaintToSvg((t) => {
    for (const { title, frame } of titled) {
      const theme = figureTheme(backdropOf(frame), themeColors);
      paintFigureTitle(t, title, fonts ? withFontRefs(theme) : theme);
    }
  }, fonts);
  return <div data-figure-titles="" style={{ position: "absolute", inset: 0, pointerEvents: "none" }} dangerouslySetInnerHTML={{ __html: svg }} />;
}
