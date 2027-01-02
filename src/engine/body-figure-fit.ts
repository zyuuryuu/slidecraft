/**
 * body-figure-fit.ts — how ONE body box is shared by its text and one visual: the text's box and the visual's box, from
 * the text's estimated height and the visual's own shape. Read by `<!-- arrange -->` (body-arrange-layout, #855) and by a
 * column that holds both (column-figures, #1140), so the two never size the same content differently (R8). Text height
 * uses title-fit's measureLines (the one wrap estimate); the split itself is body-arrange.arrangeBody. Pure (R2).
 */
import { insetHeightIn } from "./text-insets";
import type { FigureBlock, Paragraph } from "./slide-schema";
import type { PlaceholderInfo } from "./template-loader";
import type { ArrangeMarker } from "./figure-placement";
import { arrangeBody, type Arranged } from "./body-arrange";
import { resolvedImageAspect } from "./visual-placement";
import { measureLines } from "./title-fit";
import { baseLineFactor, DEFAULT_MARL_PT, gapAbovePt } from "./list-indent";
import { estimateTableRowHeightsIn, TABLE_CELL } from "./table-layout";
import { barColumns } from "./table-visuals";
import { parseDiagramYaml } from "./diagram-node-shrink";
import { computeLayout } from "./layout-engine";

const LINE_HEIGHT = 1.2; // measureLines' line height
const DEFAULT_PT = 18;
const BULLET_INDENT_IN = DEFAULT_MARL_PT / 72; // the hanging indent of a template that states none (#954)
const BORDER_IN = 1 / 96; // one 1px cell border at the preview's 96 px/in

/** The figure's intrinsic w/h where it can be known without drawing it; undefined = it fits any box.
 *  (A table has a natural height instead — see slideArrangement.) */
export function figureAspect(f: FigureBlock): number | undefined {
  if (f.kind === "image") return resolvedImageAspect(f);
  if (f.kind === "mermaid") {
    const vb = /viewBox="\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(f.svgCache ?? "");
    return vb && Number(vb[2]) > 0 ? Number(vb[1]) / Number(vb[2]) : undefined;
  }
  if (f.kind === "diagram") {
    const spec = parseDiagramYaml(f.yaml);
    const pos = spec ? computeLayout(spec) : [];
    if (pos.length === 0) return undefined;
    const w = Math.max(...pos.map((p) => p.x + p.w)) - Math.min(...pos.map((p) => p.x));
    const h = Math.max(...pos.map((p) => p.y + p.h)) - Math.min(...pos.map((p) => p.y));
    return w > 0 && h > 0 ? w / h : undefined;
  }
  return undefined;
}

/** The space between a text and the figure under it: right under a heading, the figure starts where a text would, so
 *  that a table and the bullets of the next column start at one height. */
export const gapUnder = (paragraphs: readonly Paragraph[], usual: number): number => (paragraphs[paragraphs.length - 1]?.heading ? 0.05 : usual);

export function fitTextAndFigure(body: PlaceholderInfo, paragraphs: readonly Paragraph[], fig: FigureBlock, mode: ArrangeMarker | "side"): Arranged {
  const st = body.style;
  const pt = st.fontSize > 0 ? st.fontSize : DEFAULT_PT;
  // measureLines' wrap estimate (R8) + what PowerPoint adds around it: the bullet's hanging indent narrows
  // the line, and each paragraph has space before it (bundled masters: 6pt or 20% of a line). Errs tall —
  // a gap under the text is harmless, text running into the figure is not.
  const indent = paragraphs.some((p) => p.bullet) ? BULLET_INDENT_IN : 0;
  // A template that states wider spacing (#977) is taken at its word.
  const lineEm = LINE_HEIGHT * baseLineFactor(st.levelSpacing);
  const ownGap = Math.max(0, ...paragraphs.map((_, i) => gapAbovePt(paragraphs, i, st.levelSpacing, pt)));
  const paraGap = (paragraphs.length * Math.max(6, pt * 0.2, ownGap)) / 72;
  const textHeight = (w: number) => measureLines(paragraphs, { w: w - indent, h: 0 }, pt).lines * (pt / 72) * lineEm + paraGap + insetHeightIn(st);
  const box = { x: st.x, y: st.y, w: st.w, h: st.h };
  // A table takes its estimated rows' height (table-layout, the estimate table-overflow reads) plus one cell
  // border per row line (the preview draws 1px borders that the row estimate leaves out, so a box cut to
  // the bare estimate clips the last row's bottom edge).
  const naturalHeight = fig.kind === "table"
    ? (w: number) => estimateTableRowHeightsIn(fig.rows, w, 0, TABLE_CELL.fontPt, barColumns(fig)).reduce((a, b) => a + b, 0) + (fig.rows.length + 1) * BORDER_IN
    : undefined;
  return arrangeBody({ box, gap: gapUnder(paragraphs, 0.2), textHeight, aspect: figureAspect(fig), naturalHeight }, mode);
}
