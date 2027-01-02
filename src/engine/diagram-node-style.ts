/**
 * diagram-node-style.ts — the style a box-and-line figure's node is painted with. Pure (R2).
 */
import { NodeStyleSchema, type DiagramSpec, type Node } from "./schema";
import type { ResolvedStyle } from "./draw-target";
import { contrastRatio } from "./contrast";
import { DEFAULT_THEME, figureColorsOf, type ThemeConfig } from "./theme";

const UNCHOSEN_INK = NodeStyleSchema.parse({}).font_color.toUpperCase();
/** The ink on a light fill whose text has no colour: white can't be read there. */
const DARK_INK = "#1E293B";
const READABLE_CONTRAST = 3;

/** The style a node is painted with: defaults ← its classDef ← its inline `style`. ONE resolution
 *  shared by the painter and by the shrink diagnostic (#473) that reads the painted label font (R8). A node with no
 *  fill of its own takes `theme`'s box colour, with that box's ink unless its text has a colour too (#945; the schema
 *  fills white in, so white there means "not chosen"). For the same reason a light fill of its own gets dark ink (#1341). */
export function resolveNodeStyle(spec: DiagramSpec, node: Node, theme: ThemeConfig = DEFAULT_THEME): ResolvedStyle {
  const style: ResolvedStyle = {
    fill: undefined,
    border: undefined,
    border_width: 1.5,
    border_dash: false,
    font_color: "#FFFFFF",
    font_size: 11,
    font_bold: true,
  };
  if (node.class && spec.classDefs[node.class]) Object.assign(style, spec.classDefs[node.class]);
  if (node.style) Object.assign(style, node.style);
  if (!style.fill) {
    const { box } = figureColorsOf(theme);
    style.fill = box.fill;
    if (style.font_color.toUpperCase() === UNCHOSEN_INK) style.font_color = box.ink;
  } else if (style.font_color.toUpperCase() === UNCHOSEN_INK && /^#?[0-9a-f]{6}$/i.test(style.fill) && contrastRatio(UNCHOSEN_INK, style.fill) < READABLE_CONTRAST) {
    style.font_color = DARK_INK;
  }
  return style;
}
