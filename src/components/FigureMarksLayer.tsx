/**
 * FigureMarksLayer.tsx — the preview half of the #858 emphasis marks (red circle / box + label over a
 * figure). Draws the SAME layers the PPTX export paints (figure-marks-layout.slideMarkLayers →
 * paintMarks), through the shared SVG backend, so preview / HTML export / MCP image == export (R8).
 * Renders nothing for a slide without marks.
 */
import type { SlideIR } from "../engine/slide-schema";
import type { LayoutInfo } from "../engine/template-loader";
import type { DiagramFonts } from "../engine/diagram-fonts";
import { slideMarkLayers, paintMarks } from "../engine/figure-marks-layout";
import { renderPaintToSvg } from "../engine/svg-writer";

interface Props {
  slide: SlideIR;
  layout: LayoutInfo | undefined;
  fonts: DiagramFonts | undefined;
}

export default function FigureMarksLayer({ slide, layout, fonts }: Props) {
  const layers = layout ? slideMarkLayers(slide, layout.placeholders) : [];
  if (layers.length === 0) return null;
  return (
    <div
      data-figure-marks=""
      style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
      dangerouslySetInnerHTML={{ __html: renderPaintToSvg((t) => paintMarks(t, layers), fonts) }}
    />
  );
}
