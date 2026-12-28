/**
 * chart-axis-check.ts — #1057 never-silent: values of a bar / line chart outside its value axis. The painter and
 * the native chart both cut them at the plot's edge, so a reader sees a wrong amount. Same range as the drawing
 * (xychartRange, R8). #1062 adds the settings that cannot take effect, #1090 the data and setting names that were not read as written (chart-data-check). Pure logic (R2).
 */
import { colorProblems } from "./chart-own-colors";
import { quadrantProblems } from "./quadrant-data";
import { roadmapProblems } from "./roadmap-phases";
import type { SlideIR } from "./slide-schema";
import type { DiagramSpec, Scatter } from "./schema";
import { isDoughnut } from "./diagram-pie";
import { scatterOutside, scatterProblems } from "./scatter-data";
import { dataMismatch, unknownSettings } from "./chart-data-check";
import { isRight, reachedValues, rightRange, settingProblems, withinCategories, xychartRange } from "./xychart-data";
import { extraProblems } from "./xychart-extras";
import { parseDiagramYaml } from "./diagram-node-shrink";
import { placedFigures } from "./figure-placement";
import { slideBlockDiagrams } from "./slide-diagrams";

const SHOWN = 3;

export interface ChartIssue { id: "chart-value-outside-axis" | "chart-setting" | "chart-data-mismatch"; message: string }

const setting = (message: string): ChartIssue => ({ id: "chart-setting", message });
const listed = (out: readonly string[]) => `${out.slice(0, SHOWN).join(" / ")}${out.length > SHOWN ? " ほか" : ""}`;

function pieIssues(spec: DiagramSpec): ChartIssue[] {
  const lost = (spec.pie?.highlight ?? []).filter((n) => !spec.nodes.some((s) => s.label === n));
  return [
    ...(lost.length ? [setting(`highlight の名前が項目にありません: ${lost.join(" / ")}`)] : []),
    ...colorProblems(spec.pie?.colors, spec.nodes.map((s) => s.label)).map(setting),
    ...(spec.pie?.center && !isDoughnut(spec) ? [setting("center（中央の文字）は style: doughnut（ドーナツ）のときだけ表示します")] : []),
  ];
}

function scatterIssues(s: Scatter): ChartIssue[] {
  const out = scatterOutside(s);
  return [
    ...scatterProblems(s).map(setting),
    ...(out.length ? [{ id: "chart-value-outside-axis" as const, message: `点 ${out.length} 件が軸の範囲の外にあり、端に寄せて描かれます: ${listed(out)}。xmin / xmax / ymin / ymax を広げるか、書かずに自動にしてください` }] : []),
  ];
}

/** #1090: what the source says and the chart does not show. */
function sourceIssues(spec: DiagramSpec, yaml: string): ChartIssue[] {
  const mismatch = dataMismatch(spec, yaml);
  const unknown = unknownSettings(spec, yaml);
  return [...(mismatch ? [{ id: "chart-data-mismatch" as const, message: mismatch }] : []), ...(unknown ? [setting(unknown)] : [])];
}

/** Per chart of the slide: the values outside its axis, and (#1062) each setting that does not take effect. */
export function chartIssues(slide: SlideIR): ChartIssue[] {
  const yamls = [...placedFigures(slide).flatMap(({ figure }) => (figure.kind === "diagram" ? [figure.yaml] : [])), ...slideBlockDiagrams(slide)];
  return yamls.flatMap((yaml) => {
    const spec = parseDiagramYaml(yaml);
    if (!spec) return [];
    const source = sourceIssues(spec, yaml);
    if (spec.type === "pie") return [...source, ...pieIssues(spec)];
    if (spec.type === "scatter" && spec.scatter) return [...source, ...scatterIssues(spec.scatter)];
    if (spec.type === "quadrant" && spec.quadrant) return [...source, ...quadrantProblems(spec.quadrant).map(setting)];
    if (spec.type === "gantt" && spec.gantt) return [...source, ...roadmapProblems(spec.gantt).map(setting)];
    if (spec.type !== "xychart" || !spec.xychart) return source;
    const x = withinCategories(spec.xychart);
    const left = xychartRange(x);
    const right = rightRange(x);
    const { ymin, ymax } = left;
    const settings = [...source, ...[...settingProblems(x), ...extraProblems(x)].map(setting)];
    const out = reachedValues(x).flatMap(({ si, ci, at }) => {
      const axis = right && isRight(x, si) ? right : left;
      return at < axis.ymin || at > axis.ymax ? [`${x.series[si].name || `${x.series[si].kind} ${si + 1}`}・${x.categories[ci] ?? ci + 1} = ${at}`] : [];
    });
    for (const l of x.lines ?? []) if (l.value < ymin || l.value > ymax) out.push(`lines の ${l.label || "線"} = ${l.value}`);
    if (out.length === 0) return settings;
    return [...settings, { id: "chart-value-outside-axis", message: `グラフの値 ${out.length} 件が縦軸の範囲（${ymin}〜${ymax}）の外にあり、端で切れて描かれます: ${listed(out)}。ymin / ymax${right ? "（右の軸は ymin2 / ymax2）" : ""} を広げるか、書かずに自動にしてください` }];
  });
}
