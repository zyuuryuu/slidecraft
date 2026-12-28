/**
 * chart-axis-check.ts — #1057 never-silent: values of a bar / line chart outside its value axis. The painter and
 * the native chart both cut them at the plot's edge, so a reader sees a wrong amount. Same range as the drawing
 * (xychartRange, R8). #1062 adds the settings that cannot take effect. Pure logic (R2).
 */
import type { SlideIR } from "./slide-schema";
import { reachedValues, settingProblems, xychartRange } from "./xychart-data";
import { parseDiagramYaml } from "./diagram-node-shrink";
import { placedFigures } from "./figure-placement";

const SHOWN = 3;

export interface ChartIssue { id: "chart-value-outside-axis" | "chart-setting"; message: string }

/** Per chart of the slide: the values outside its axis, and (#1062) each setting that does not take effect. */
export function chartIssues(slide: SlideIR): ChartIssue[] {
  return placedFigures(slide).flatMap(({ figure }) => {
    const spec = figure.kind === "diagram" ? parseDiagramYaml(figure.yaml) : undefined;
    const x = spec?.type === "xychart" ? spec.xychart : undefined;
    if (!x) return [];
    const { ymin, ymax } = xychartRange(x);
    const settings = settingProblems(x).map((message): ChartIssue => ({ id: "chart-setting", message }));
    const out = reachedValues(x).flatMap(({ si, ci, at }) =>
      at < ymin || at > ymax ? [`${x.series[si].name || `${x.series[si].kind} ${si + 1}`}・${x.categories[ci] ?? ci + 1} = ${at}`] : []);
    if (out.length === 0) return settings;
    return [...settings, { id: "chart-value-outside-axis", message: `グラフの値 ${out.length} 件が縦軸の範囲（${ymin}〜${ymax}）の外にあり、端で切れて描かれます: ${out.slice(0, SHOWN).join(" / ")}${out.length > SHOWN ? " ほか" : ""}。ymin / ymax を広げるか、書かずに自動にしてください` }];
  });
}
