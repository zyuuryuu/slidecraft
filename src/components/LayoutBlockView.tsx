/**
 * LayoutBlockView.tsx — a ```layout block in the preview: the SAME painter as the export, as a full-slide transparent
 * SVG, then the figures written inside it (#1069) by the same renderer as a ```diagram of its own.
 */
import { renderPaintToSvg } from "../engine/svg-writer";
import { paintLayoutBlock, type LayoutBlockOpts } from "../engine/layout-block-paint";
import { layoutBlockFigures } from "../engine/layout-block-figures";
import type { Box } from "../engine/draw-target";
import DiagramSvgOverlay from "./DiagramSvgOverlay";

interface Props {
  source: string;
  box: Box;
  opts: LayoutBlockOpts;
  /** The page's colour behind a figure that stands on no fill of the block. */
  backdropOf: (box: Box) => string | undefined;
}

export default function LayoutBlockView({ source, box, opts, backdropOf }: Props) {
  const svg = renderPaintToSvg((t) => { paintLayoutBlock(t, source, box, opts); }, opts.fonts);
  return (
    <>
      <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }} dangerouslySetInnerHTML={{ __html: svg }} />
      {layoutBlockFigures(source, box, opts).figures.map((f, i) => (
        <DiagramSvgOverlay key={i} diagramYaml={f.yaml} region={f.region} fonts={opts.fonts} themeColors={opts.themeColors} backdrop={f.backdrop ?? backdropOf(f.region)} />
      ))}
    </>
  );
}
