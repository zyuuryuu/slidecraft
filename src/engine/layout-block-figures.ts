/**
 * layout-block-figures.ts — #1069: the `<diagram>`s of a ```layout block, each with the box the block's solver gave it.
 * The preview and the PPTX export draw them after the block's own shapes, by the same path as a ```diagram
 * of its own (so `charts: "native"` works too), and deck-diagnostics reads the same boxes (R8). Pure (R2).
 */
import type { Box, FigureBox } from "./draw-target";
import { arrangedIn, isChartSpec } from "./figure-draw-region";
import { contentFillOf, planLayoutBlock, type LayoutBlockOpts } from "./layout-block-paint";
import { alignFigures, type PlacedFigure } from "./layout-block-figure-align";
import type { Laid } from "./layout-block-flex";
import { unwrittenMessage, LEGIBLE_LABEL_PT, parseDiagramYaml } from "./diagram-node-shrink";
import { smallestText } from "./layout-block-figure-text";
import { nodeTextPt } from "./figure-text";

export interface BlockFigure {
  yaml: string;
  region: FigureBox;
  /** The fill it stands on ("#RRGGBB"); undefined = the page (figureBackdrop says its colour). */
  backdrop?: string;
}

/** The figures of `src` laid out in `box`; `issues` = those too small to read there. One whose YAML cannot be read is
 *  left out (diagram-invalid reports it). */
export function layoutBlockFigures(src: string, box: Box, opts: LayoutBlockOpts): { figures: BlockFigure[]; issues: string[] } {
  if (!src.includes("<diagram")) return { figures: [], issues: [] };
  const plan = planLayoutBlock(src, box, opts);
  const figures: BlockFigure[] = [];
  const issues: string[] = [];
  const found: (PlacedFigure & { yaml: string; backdrop?: string })[] = [];
  const walk = (l: Laid, parents: readonly Laid[], backdrop?: string): void => {
    const on = contentFillOf(l, plan.colors) ?? backdrop;
    l.kids.forEach((k) => walk(k, [...parents, l], on));
    if (l.node.t !== "diagram") return;
    const spec = parseDiagramYaml(l.node.yaml);
    if (!spec) return;
    found.push({ laid: l, parents, spec, yaml: l.node.yaml, backdrop, region: arrangedIn(spec, { x: l.x, y: l.y, w: l.w, h: l.h, ...(isChartSpec(spec) ? { textPt: nodeTextPt(plan.basePt) } : {}) }) });
  };
  walk(plan.laid, []);
  alignFigures(found).forEach((region, i) => {
    const { spec, yaml, backdrop } = found[i];
    figures.push({ yaml, region, backdrop });
    const pt = smallestText(spec, region);
    if (pt < LEGIBLE_LABEL_PT - 0.05) issues.push(`図（${spec.type}）の置き場所が小さく、文字が約 ${pt.toFixed(1)}pt まで縮みます（可読の目安 ${LEGIBLE_LABEL_PT}pt）。図の幅か高さを広げるか、並べる数を減らしてください`);
    const unwritten = unwrittenMessage(spec, region);
    if (unwritten) issues.push(unwritten);
  });
  return { figures, issues };
}
