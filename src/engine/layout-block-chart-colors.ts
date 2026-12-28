/**
 * layout-block-chart-colors.ts — one colour for a name in a chart and in the words beside it.
 *
 * A chart cannot draw two series in one colour, so where a template repeats an accent, its charts give the second name
 * another colour (series-colors.namedAccents). In a ```layout block that has such a chart, `var(--accentN)` of the text
 * is that colour too. Only for accents the charts' `colors` name: every other block keeps its theme colours. Pure (R2).
 */
import type { ColorRef } from "./layout-block-color";
import { accentOf } from "./chart-own-colors";
import { loadDiagramYaml } from "./diagram-yaml";
import { figureColors } from "./figure-colors";
import type { LNode } from "./layout-block-parse";
import { DiagramSpecSchema, type DiagramSpec } from "./schema";

/** undefined = a source that cannot be read (diagram-invalid reports it). */
function specOf(yaml: string): DiagramSpec | undefined {
  try {
    return DiagramSpecSchema.safeParse(loadDiagramYaml(yaml)).data;
  } catch {
    return undefined;
  }
}

/** The accents ("accent3" → "RRGGBB") that the charts under `root` draw in another colour than the theme's.
 *  @param page the colour behind the block; `fillOf` = the colour of a filled box, which is then behind the chart */
export function chartAccents(root: LNode, themeColors: Readonly<Record<string, string>>, page: string, fillOf: (c: ColorRef) => string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (n: LNode, behind: string): void => {
    if (n.t === "box") {
      const on = n.style.bg ? fillOf(n.style.bg) : behind;
      n.children.forEach((c) => walk(c, on));
    }
    if (n.t !== "diagram") return;
    const spec = specOf(n.yaml);
    const named = [spec?.xychart, spec?.pie, spec?.scatter, spec?.quadrant, spec?.gantt].flatMap((c) => c?.colors ?? []).flatMap((c) => accentOf(c.color) ?? []);
    if (!named.length) return;
    const drawn = figureColors(themeColors, `#${behind}`)?.accents ?? {};
    for (const k of named) {
      const own = drawn[k]?.replace(/^#/, "").toUpperCase();
      if (own && own !== themeColors[k]?.replace(/^#/, "").toUpperCase()) out[k] ??= own;
    }
  };
  walk(root, page);
  return out;
}
