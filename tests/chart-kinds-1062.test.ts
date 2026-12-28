/**
 * chart-kinds-1062.test.ts — #1062: stacked / 100 % / waterfall / sideways bars, areas, value labels and the
 * highlight. The shapes, the native chart and the diagnostics read the same amounts (xychart-data).
 */
import { describe, it, expect } from "vitest";
import { load as loadYaml } from "js-yaml";
import { midnightExecutive } from "../src/engine/theme";
import { parseDiagramJson, type DiagramSpec } from "../src/engine/schema";
import { computeXychartLayout } from "../src/engine/diagram-xychart";
import { dimColor } from "../src/engine/series-colors";
import { MINUS, barSpans, labelFormat, labelText, settingProblems, stackTotals, xychartRange } from "../src/engine/xychart-data";
import { canSerializeToMermaid, diagramSpecToYaml } from "../src/engine/diagram-serialize";
import { chartSpecToNativeChart, nativeChartRect } from "../src/engine/pptx-native-chart";
import { buildNativeChartParts } from "../src/engine/pptx-native-chart-parts";
import * as S from "../src/mcp/session";
import { templateBytes } from "./native-chart-fixtures";

type Series = { kind: "bar" | "line" | "area"; name?: string; values: number[] };
const chart = (set: Record<string, unknown>, categories: string[], series: Series[]): DiagramSpec =>
  parseDiagramJson(JSON.stringify({ type: "xychart", direction: "TB", nodes: [], edges: [], xychart: { ...set, categories, series } }));
const theme = midnightExecutive();
const xmlOf = async (s: DiagramSpec) => (await buildNativeChartParts(chartSpecToNativeChart(s, theme)!, nativeChartRect(s)!)).chartXml;

const STACK = chart({ style: "stacked", labels: true }, ["2023", "2024"], [
  { kind: "bar", name: "国内", values: [68, 70] }, { kind: "bar", name: "海外", values: [31, 42] },
]);
const STEPS = ["2024年度", "増収", "原価改善", "人件費", "広告費", "2025年度"];
const WATERFALL = chart({ style: "waterfall", labels: true, totals: ["2024年度", "2025年度"] }, STEPS, [{ kind: "bar", name: "利益", values: [50, 18, 9, -7, -5, 65] }]);

describe("#1062 amounts", () => {
  it("a stacked bar ends at the running sum, and the sum is written once per bar", () => {
    expect(barSpans(STACK.xychart!).map((b) => [b.from, b.to])).toEqual([[0, 68], [0, 70], [68, 99], [70, 112]]);
    expect(stackTotals(STACK.xychart!).map((t) => t.value)).toEqual([99, 112]);
    const lay = computeXychartLayout(STACK, 0.8);
    expect(lay.values.filter((v) => v.bold).map((v) => v.text)).toEqual(["99", "112"]);
    const [low, , high] = lay.bars;
    expect(high.y + high.h).toBeCloseTo(low.y, 6);
  });

  it("negative pieces pile up below 0, apart from the positive ones", () => {
    const x = chart({ style: "stacked" }, ["a"], [{ kind: "bar", values: [10] }, { kind: "bar", values: [-4] }, { kind: "bar", values: [5] }, { kind: "bar", values: [-1] }]).xychart!;
    expect(barSpans(x).map((b) => [b.from, b.to])).toEqual([[0, 10], [0, -4], [10, 15], [-4, -5]]);
  });

  it("a 100 % bar always fills the axis", () => {
    const x = chart({ style: "percent" }, ["a", "b"], [{ kind: "bar", values: [1, 30] }, { kind: "bar", values: [3, 10] }]).xychart!;
    expect(barSpans(x).filter((b) => b.si === 1).map((b) => b.to)).toEqual([100, 100]);
    expect(xychartRange(x)).toEqual({ ymin: 0, ymax: 100, step: 20 });
  });

  it("a waterfall runs from total to total: 50 → 68 → 77 → 70 → 65", () => {
    expect(barSpans(WATERFALL.xychart!).map((b) => [b.from, b.to, b.role])).toEqual([
      [0, 50, "total"], [50, 68, "up"], [68, 77, "up"], [77, 70, "down"], [70, 65, "down"], [0, 65, "total"],
    ]);
    expect(computeXychartLayout(WATERFALL, 0.8).values.map((v) => v.text)).toEqual(["50", "+18", "+9", "−7", "−5", "65"]);
  });

  it("an axis reaches the top of the stack, not of the largest value", () => {
    expect(xychartRange(STACK.xychart).ymax).toBeGreaterThanOrEqual(112);
  });

  it("labels are written in full, with the decimals of the data", () => {
    expect([labelText(1234567, 0), labelText(12.5, 1), labelText(-3, 0, true), labelText(3, 0, true)]).toEqual(["1,234,567", "12.5", "−3", "+3"]);
    expect([labelFormat(1), labelFormat(0, MINUS)]).toEqual(['#,##0.0;"−"#,##0.0', '"−"#,##0;"−"#,##0']);
  });
});

describe("#1062 shapes", () => {
  it("sideways: the first category is on top and bars grow to the right from one line", () => {
    const lay = computeXychartLayout(chart({ horizontal: true, labels: true }, ["a", "b"], [{ kind: "bar", values: [10, 5] }]), 0.8);
    const [a, b] = lay.bars;
    expect(a.y).toBeLessThan(b.y);
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(a.w).toBeCloseTo(b.w * 2, 6);
    expect(lay.yticks.every((t) => t.x !== undefined)).toBe(true);
  });

  it("a stacked area lies on the one below", () => {
    const [low, high] = computeXychartLayout(chart({ style: "stacked" }, ["a", "b"], [{ kind: "area", values: [1, 2] }, { kind: "area", values: [3, 4] }]), 0.8).areas;
    expect(high.lower).toEqual(low.upper);
  });

  it("a highlighted category keeps its colour, the others fade towards the page", () => {
    const { bars } = computeXychartLayout(chart({ highlight: ["b"] }, ["a", "b"], [{ kind: "bar", values: [1, 2] }]), 0.8);
    expect(bars.map((b) => !!b.dim)).toEqual([true, false]);
    expect(dimColor("#FF0000", theme)).not.toBe("#FF0000");
  });

  it("nothing leaves the frame when the chart is laid out in a small region", () => {
    for (const s of [STACK, WATERFALL, chart({ horizontal: true, labels: true }, STEPS, [{ kind: "bar", values: [1240, 860, 542, 318, 96, 1] }])]) {
      const { bbox, bars, values } = computeXychartLayout(s, 0.8, { w: 4, h: 2.6 });
      for (const r of [...bars, ...values]) {
        expect(r.x).toBeGreaterThanOrEqual(bbox.minX - 0.01);
        expect(r.y).toBeGreaterThanOrEqual(bbox.minY - 0.01);
        expect(r.x + r.w).toBeLessThanOrEqual(bbox.maxX + 0.12);
        expect(r.y + r.h).toBeLessThanOrEqual(bbox.maxY + 0.01);
      }
    }
  });
});

describe("#1062 native chart (R8: the same amounts as the shapes)", () => {
  it("stacked: the author's numbers, plus the sums as labels of a series without a fill or a legend entry", async () => {
    const nc = chartSpecToNativeChart(STACK, theme)!;
    expect(nc.options.barGrouping).toBe("stacked");
    expect(nc.data.map((d) => [d.name, d.values])).toEqual([["国内", [68, 70]], ["海外", [31, 42]], ["合計", [99, 112]]]);
    expect(nc.options.valAxisMaxVal).toBe(xychartRange(STACK.xychart).ymax);
    const xml = await xmlOf(STACK);
    expect(xml).toContain('<c:legendEntry><c:idx val="2"/><c:delete val="1"/></c:legendEntry>');
    const positions = [...xml.matchAll(/<c:dLblPos val="(\w+)"/g)].map((m) => m[1]);
    expect(new Set(positions)).toEqual(new Set(["ctr", "inBase"])); // PowerPoint rejects outEnd on a stacked chart
  });

  it("waterfall: base + step = where the painter's bar ends", () => {
    const { data } = chartSpecToNativeChart(WATERFALL, theme)!;
    const [base, total, up, down] = data.map((d) => d.values);
    const tops = barSpans(WATERFALL.xychart!).map((b) => Math.max(b.from, b.to));
    expect(base.map((v, i) => v + total[i] + up[i] + down[i])).toEqual(tops);
  });

  it("a waterfall that goes below 0 is drawn as shapes, not as a wrong chart", () => {
    expect(chartSpecToNativeChart(chart({ style: "waterfall" }, ["a", "b"], [{ kind: "bar", values: [5, -9] }]), theme)).toBeNull();
  });

  it("sideways: bars run right, first category on top, value axis at the bottom", async () => {
    const xml = await xmlOf(chart({ horizontal: true }, ["a", "b"], [{ kind: "bar", values: [1, 2] }]));
    expect(xml).toContain('<c:barDir val="bar"/>');
    expect(xml.match(/<c:catAx>[\s\S]*?<\/c:catAx>/)![0]).toContain('<c:orientation val="maxMin"/>');
    expect(xml.match(/<c:valAx>[\s\S]*?<\/c:valAx>/)![0]).toContain('<c:crosses val="max"/>');
  });

  it("100 %: the axis is 0 to 1 shown as %, for bars and areas", async () => {
    for (const kind of ["bar", "area"] as const) {
      const s = chart({ style: "percent" }, ["a", "b"], [{ kind, values: [1, 2] }, { kind, values: [3, 4] }]);
      expect(chartSpecToNativeChart(s, theme)!.options).toMatchObject({ valAxisMaxVal: 1, valAxisLabelFormatCode: '0%;"−"0%' });
      expect(await xmlOf(s)).toContain('<c:grouping val="percentStacked"/>');
    }
  });

  it("the highlight reaches the same bars", () => {
    const s = chart({ highlight: ["b"] }, ["a", "b", "c"], [{ kind: "bar", values: [1, 2, 3] }]);
    expect(Object.keys(chartSpecToNativeChart(s, theme)!.series![0].pointColors!)).toEqual(["0", "2"]);
  });
});

describe("#1062 text form and review", () => {
  it("the settings survive YAML, and Mermaid is not offered for them", () => {
    const back = parseDiagramJson(JSON.stringify(loadYaml(diagramSpecToYaml(WATERFALL))));
    expect(back.xychart).toEqual(WATERFALL.xychart);
    expect(canSerializeToMermaid(WATERFALL)).toBe(false);
    expect(canSerializeToMermaid(chart({}, ["a"], [{ kind: "bar", values: [1] }]))).toBe(true);
  });

  it("says what does not take effect", () => {
    const say = (set: Record<string, unknown>, series: Series[]) => settingProblems(chart(set, ["a", "b"], series).xychart!).join("\n");
    expect(say({ horizontal: true }, [{ kind: "line", values: [1, 2] }])).toContain("horizontal");
    expect(say({ highlight: ["z"] }, [{ kind: "bar", values: [1, 2] }])).toContain("z");
    expect(say({ totals: ["a"] }, [{ kind: "bar", values: [1, 2] }])).toContain("totals");
    expect(say({ style: "waterfall", totals: ["b"] }, [{ kind: "bar", values: [1, 2] }])).toContain("足すと 1");
    expect(say({ style: "waterfall" }, [{ kind: "bar", values: [1, 2] }, { kind: "bar", name: "余り", values: [1, 2] }])).toContain("余り");
    expect(settingProblems(WATERFALL.xychart!)).toEqual([]);
  });

  it("reaches the review, and a stack inside its axis raises nothing", async () => {
    const issues = async (s: DiagramSpec) => {
      const session = S.createSession();
      await S.newProject(session, templateBytes(), `# 図\n\n\`\`\`diagram\n${diagramSpecToYaml(s)}\n\`\`\`\n`);
      return S.getDiagnostics(session).issues.map((i) => i.id);
    };
    expect(await issues(chart({ highlight: ["z"] }, ["a"], [{ kind: "bar", values: [1] }]))).toContain("chart-setting");
    expect(await issues(chart({ style: "stacked", ymax: 15 }, ["a"], [{ kind: "bar", values: [10] }, { kind: "bar", values: [10] }]))).toContain("chart-value-outside-axis");
    for (const id of ["chart-setting", "chart-value-outside-axis"]) expect(await issues(STACK)).not.toContain(id);
  });
});
