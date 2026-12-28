/**
 * layout-block-figures.ts — #1069: the `<diagram>`s of a ```layout block, each with the box the block's solver gave it.
 * The preview and the PPTX export draw them after the block's own shapes, by the same path as a ```diagram
 * of its own (so `charts: "native"` works too), and deck-diagnostics reads the same boxes (R8). Pure (R2).
 */
import type { Box, FigureBox } from "./draw-target";
import { SECOND_ENGINE_TYPES } from "./diagram-painter";
import { arrangedIn, isChartSpec } from "./figure-draw-region";
import { paintedExtent } from "./figure-painted-extent";
import type { DiagramSpec } from "./schema";
import { contentFillOf, planLayoutBlock, type LayoutBlockOpts } from "./layout-block-paint";
import { alignFigures, type PlacedFigure } from "./layout-block-figure-align";
import type { Laid } from "./layout-block-flex";
import { unwrittenMessage, diagramNodeShrink, LEGIBLE_LABEL_PT, parseDiagramYaml } from "./diagram-node-shrink";
import { nodeTextPt } from "./figure-text";
import { nativeChartRect } from "./pptx-native-chart";

export interface BlockFigure {
  yaml: string;
  region: FigureBox;
  /** The fill it stands on ("#RRGGBB"); undefined = the page (figureBackdrop says its colour). */
  backdrop?: string;
}

/** The smallest text of a chart (its axis labels, pt) before the chart is fitted into its box. */
const CHART_PT = 9;

/** The smallest text (pt) of a figure drawn in `region`. A chart may become a native one, whose labels follow its own
 *  scale; every other type is read off what the painter draws there (#1215: a gantt chart was taken for 9pt). */
function smallestText(spec: DiagramSpec, region: FigureBox): number {
  const boxes = diagramNodeShrink(spec, region)?.minLabelPt;
  if (boxes !== undefined) return boxes;
  if (isChartSpec(spec)) return CHART_PT * (nativeChartRect(spec, region)?.scale ?? 1);
  return SECOND_ENGINE_TYPES.has(spec.type) ? paintedExtent(spec, { omitTitle: true, useHeaderBar: false, region })?.minFontPt ?? Infinity : Infinity;
}

/** Below this (pt) a figure's text is read with effort beside the text of a page: the block says so as a hint. */
const COMFORTABLE_PT = 10;

/** The figures of `src` laid out in `box`; `issues` = those too small to read there, `small` = those read with effort. One whose YAML cannot be read is
 *  left out (diagram-invalid reports it). */
export function layoutBlockFigures(src: string, box: Box, opts: LayoutBlockOpts): { figures: BlockFigure[]; issues: string[]; small: string[] } {
  if (!src.includes("<diagram")) return { figures: [], issues: [], small: [] };
  const plan = planLayoutBlock(src, box, opts);
  const figures: BlockFigure[] = [];
  const issues: string[] = [];
  const small: string[] = [];
  const found: (PlacedFigure & { yaml: string; backdrop?: string })[] = [];
  const walk = (l: Laid, parents: readonly Laid[], backdrop?: string): void => {
    const on = contentFillOf(l, plan.colors) ?? backdrop;
    l.kids.forEach((k) => walk(k, [...parents, l], on));
    if (l.node.t !== "diagram") return;
    const spec = parseDiagramYaml(l.node.yaml);
    if (!spec) return;
    found.push({ laid: l, parents, spec, yaml: l.node.yaml, backdrop, region: arrangedIn(spec, { x: l.x, y: l.y, w: l.w, h: l.h, ...(isChartSpec(spec) ? { textPt: nodeTextPt(opts.basePt) } : {}) }) });
  };
  walk(plan.laid, []);
  alignFigures(found).forEach((region, i) => {
    const { spec, yaml, backdrop } = found[i];
    figures.push({ yaml, region, backdrop });
    const pt = smallestText(spec, region);
    if (pt < LEGIBLE_LABEL_PT - 0.05) issues.push(`図（${spec.type}）の置き場所が小さく、文字が約 ${pt.toFixed(1)}pt まで縮みます（可読の目安 ${LEGIBLE_LABEL_PT}pt）。図の幅か高さを広げるか、並べる数を減らしてください`);
    else {
      const drawn = isChartSpec(spec) ? paintedExtent(spec, { omitTitle: true, useHeaderBar: false, region })?.minFontPt ?? Infinity : pt;
      if (drawn < COMFORTABLE_PT - 0.25) small.push(`図（${spec.type}）の文字が約 ${drawn.toFixed(1)}pt と小さめです。図の幅か高さを広げるか、項目を減らすと読みやすくなります`);
    }
    const unwritten = unwrittenMessage(spec, region);
    if (unwritten) issues.push(unwritten);
  });
  return { figures, issues, small };
}
