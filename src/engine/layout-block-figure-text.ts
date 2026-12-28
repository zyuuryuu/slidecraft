/**
 * layout-block-figure-text.ts — the smallest text of a figure in a ```layout block: what the block's solver keeps
 * readable (layout-block-tighten) and what the review reports (layout-block-figures), one reading (R8). Pure (R2).
 */
import type { DiagramSpec } from "./schema";
import type { FigureBox } from "./draw-target";
import { SECOND_ENGINE_TYPES } from "./diagram-painter";
import { drawnNamePt } from "./diagram-node-shrink";
import { isChartSpec } from "./figure-draw-region";
import { paintedExtent } from "./figure-painted-extent";
import { nativeChartRect } from "./pptx-native-chart";

/** The smallest text of a chart (its axis labels, pt) before the chart is fitted into its box. */
const CHART_PT = 9;

/** The smallest text (pt) of a figure drawn in `region`. A chart may become a native one, whose labels follow its own
 *  scale; every other type is read off what the painter draws there (#1215: a gantt chart was taken for 9pt). */
export function smallestText(spec: DiagramSpec, region: FigureBox): number {
  if (isChartSpec(spec)) return CHART_PT * (nativeChartRect(spec, region)?.scale ?? 1);
  if (SECOND_ENGINE_TYPES.has(spec.type)) return paintedExtent(spec, { omitTitle: true, useHeaderBar: false, region })?.minFontPt ?? Infinity;
  return drawnNamePt(spec, region) ?? Infinity;
}
