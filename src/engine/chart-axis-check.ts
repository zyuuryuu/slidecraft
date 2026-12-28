/**
 * chart-axis-check.ts — #1057 never-silent: values of a bar / line chart outside its value axis. The painter and
 * the native chart both cut them at the plot's edge, so a reader sees a wrong amount. Same range as the drawing
 * (xychartRange, R8). Pure logic (R2).
 */
import type { SlideIR } from "./slide-schema";
import { xychartRange } from "./diagram-xychart";
import { parseDiagramYaml } from "./diagram-node-shrink";
import { placedFigures } from "./figure-placement";

const SHOWN = 3;

/** One message per chart of the slide that has values outside its axis. */
export function chartAxisMessages(slide: SlideIR): string[] {
  return placedFigures(slide).flatMap(({ figure }) => {
    const spec = figure.kind === "diagram" ? parseDiagramYaml(figure.yaml) : undefined;
    const x = spec?.type === "xychart" ? spec.xychart : undefined;
    if (!x) return [];
    const { ymin, ymax } = xychartRange(x);
    const out = x.series.flatMap((s, si) => s.values.flatMap((v, i) =>
      v < ymin || v > ymax ? [`${s.name || `${s.kind} ${si + 1}`}・${x.categories[i] ?? i + 1} = ${v}`] : []));
    if (out.length === 0) return [];
    return [`グラフの値 ${out.length} 件が縦軸の範囲（${ymin}〜${ymax}）の外にあり、端で切れて描かれます: ${out.slice(0, SHOWN).join(" / ")}${out.length > SHOWN ? " ほか" : ""}。ymin / ymax を広げるか、書かずに自動にしてください`];
  });
}
