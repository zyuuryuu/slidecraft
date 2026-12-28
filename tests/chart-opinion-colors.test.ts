/**
 * The parts of a whole named 満足 / どちらでもない / 不満 are green, pale gray and red in charts, as in the split bars of a
 * table (opinion-colors, ADR-0052 D8), in the shapes and in the native chart alike.
 */
import { describe, it, expect } from "vitest";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { chartSpecToNativeChart } from "../src/engine/pptx-native-chart";
import { opinionColors } from "../src/engine/opinion-colors";
import { renderDiagramToSvg } from "../src/engine/svg-writer";
import { midnightExecutive, type ThemeConfig } from "../src/engine/theme";

const NAMES = ["満足", "どちらでもない", "不満"];
const pie = (names = NAMES, extra = "") => parseDiagramYaml(`type: pie\n${extra}nodes:\n${names.map((n, i) => `  - {id: n${i}, label: ${n}, value: ${50 - i * 10}}`).join("\n")}`)!;
const bars = (style: string, names = NAMES, extra = "", kind = "bar") =>
  parseDiagramYaml(`type: xychart\nnodes: []\nxychart:\n  style: ${style}\n${extra}  categories: [春, 夏]\n  series:\n${names.map((n, i) => `    - {kind: ${kind}, name: ${n}, values: [${50 - i * 10}, ${40 - i * 5}]}`).join("\n")}`)!;
const on = (page: string): ThemeConfig => {
  const theme = midnightExecutive();
  return { ...theme, diagram_style: { ...theme.diagram_style, slide_bg: page } };
};
const native = (spec: ReturnType<typeof pie>, page = "#FFFFFF"): string[] => {
  const nc = chartSpecToNativeChart(spec, on(page))!;
  const own = nc.options?.chartColors as string[] | undefined;
  return own ?? (nc.types ?? []).flatMap((t) => t.options.chartColors as string[]);
};

describe.each(["#FFFFFF", "#101828"])("an opinion in a chart on %s", (page) => {
  const want = opinionColors(NAMES, page.slice(1))!;

  it.each([["pie", pie()], ["stacked bars", bars("stacked")], ["percent bars", bars("percent")]])("%s", (_, spec) => {
    expect(native(spec, page).slice(0, 3)).toEqual(want);
    const svg = renderDiagramToSvg(spec, { theme: on(page) }).toUpperCase();
    for (const c of want) expect(svg).toContain(`#${c}`);
  });
});

describe("the template's colours stay", () => {
  const [good, , bad] = opinionColors(NAMES, "FFFFFF")!;
  it.each([
    ["one side only", pie(["満足", "普通", "未回答"])],
    ["a colour given by the author", bars("stacked", NAMES, "  colors: [{name: 満足, color: accent1}]\n")],
    ["bars side by side, which are no parts of a whole", bars("clustered")],
    ["lines", bars("clustered", NAMES, "", "line")],
  ])("%s", (_, spec) => {
    expect(native(spec)).not.toContain(good);
    expect(native(spec)).not.toContain(bad);
  });
});
