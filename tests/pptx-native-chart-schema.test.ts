/**
 * pptx-native-chart-schema.test.ts — #942: 書き出すネイティブ chart の XML が Open XML の規格（ECMA-376 の
 * dml-chart.xsd）の並びに従うこと。
 *
 * 規格はグラフ・系列の子要素の種類・順序・必須・個数を決めている。PptxGenJS の出力はそこから外れるので、
 * buildNativeChartParts が直す。ここでは全種類（円・棒・折れ線・面・混在・レーダー）を規格の表と突き合わせる。
 * （書き出したデッキ全体の検証は Open XML SDK の OpenXmlValidator で手動。）
 */
import { describe, it, expect } from "vitest";
import { JSDOM } from "jsdom";
import { midnightExecutive } from "../src/engine/theme";
import { chartSpecToNativeChart, nativeChartRect } from "../src/engine/pptx-native-chart";
import { buildNativeChartParts } from "../src/engine/pptx-native-chart-parts";
import type { DiagramSpec } from "../src/engine/schema";
import { PIE, RADAR, XY, XY_BAR_ONLY, XY_LINE_ONLY } from "./native-chart-fixtures";

/** [子要素, 最小, 最大] を規格の順に並べたもの。 */
type Model = [name: string, min: number, max: number][];
const N = Infinity;
const SER_HEAD: Model = [["idx", 1, 1], ["order", 1, 1], ["tx", 0, 1], ["spPr", 0, 1]];
const MODELS: Record<string, { group: Model; ser: Model }> = {
  pieChart: {
    group: [["varyColors", 0, 1], ["ser", 0, N], ["dLbls", 0, 1], ["firstSliceAng", 0, 1], ["extLst", 0, 1]],
    ser: [...SER_HEAD, ["explosion", 0, 1], ["dPt", 0, N], ["dLbls", 0, 1], ["cat", 0, 1], ["val", 0, 1], ["extLst", 0, 1]],
  },
  barChart: {
    group: [["barDir", 1, 1], ["grouping", 0, 1], ["varyColors", 0, 1], ["ser", 0, N], ["dLbls", 0, 1], ["gapWidth", 0, 1], ["overlap", 0, 1], ["serLines", 0, N], ["axId", 2, 2], ["extLst", 0, 1]],
    ser: [...SER_HEAD, ["invertIfNegative", 0, 1], ["pictureOptions", 0, 1], ["dPt", 0, N], ["dLbls", 0, 1], ["trendline", 0, N], ["errBars", 0, 1], ["cat", 0, 1], ["val", 0, 1], ["shape", 0, 1], ["extLst", 0, 1]],
  },
  lineChart: {
    group: [["grouping", 1, 1], ["varyColors", 0, 1], ["ser", 0, N], ["dLbls", 0, 1], ["dropLines", 0, 1], ["hiLowLines", 0, 1], ["upDownBars", 0, 1], ["marker", 0, 1], ["smooth", 0, 1], ["axId", 2, 2], ["extLst", 0, 1]],
    ser: [...SER_HEAD, ["marker", 0, 1], ["dPt", 0, N], ["dLbls", 0, 1], ["trendline", 0, N], ["errBars", 0, 1], ["cat", 0, 1], ["val", 0, 1], ["smooth", 0, 1], ["extLst", 0, 1]],
  },
  areaChart: {
    group: [["grouping", 0, 1], ["varyColors", 0, 1], ["ser", 0, N], ["dLbls", 0, 1], ["dropLines", 0, 1], ["axId", 2, 2], ["extLst", 0, 1]],
    ser: [...SER_HEAD, ["pictureOptions", 0, 1], ["dPt", 0, N], ["dLbls", 0, 1], ["trendline", 0, N], ["errBars", 0, 2], ["cat", 0, 1], ["val", 0, 1], ["extLst", 0, 1]],
  },
  doughnutChart: {
    group: [["varyColors", 0, 1], ["ser", 0, N], ["dLbls", 0, 1], ["firstSliceAng", 0, 1], ["holeSize", 0, 1], ["extLst", 0, 1]],
    ser: [...SER_HEAD, ["explosion", 0, 1], ["dPt", 0, N], ["dLbls", 0, 1], ["cat", 0, 1], ["val", 0, 1], ["extLst", 0, 1]],
  },
  scatterChart: {
    group: [["scatterStyle", 1, 1], ["varyColors", 0, 1], ["ser", 0, N], ["dLbls", 0, 1], ["axId", 2, 2], ["extLst", 0, 1]],
    ser: [...SER_HEAD, ["marker", 0, 1], ["dPt", 0, N], ["dLbls", 0, 1], ["trendline", 0, N], ["errBars", 0, 2], ["xVal", 0, 1], ["yVal", 0, 1], ["smooth", 0, 1], ["extLst", 0, 1]],
  },
  bubbleChart: {
    group: [["varyColors", 0, 1], ["ser", 0, N], ["dLbls", 0, 1], ["bubble3D", 0, 1], ["bubbleScale", 0, 1], ["showNegBubbles", 0, 1], ["sizeRepresents", 0, 1], ["axId", 2, 2], ["extLst", 0, 1]],
    ser: [...SER_HEAD, ["invertIfNegative", 0, 1], ["dPt", 0, N], ["dLbls", 0, 1], ["trendline", 0, N], ["errBars", 0, 2], ["xVal", 0, 1], ["yVal", 0, 1], ["bubbleSize", 0, 1], ["bubble3D", 0, 1], ["extLst", 0, 1]],
  },
  radarChart: {
    group: [["radarStyle", 1, 1], ["varyColors", 0, 1], ["ser", 0, N], ["dLbls", 0, 1], ["axId", 2, 2], ["extLst", 0, 1]],
    ser: [...SER_HEAD, ["marker", 0, 1], ["dPt", 0, N], ["dLbls", 0, 1], ["cat", 0, 1], ["val", 0, 1], ["extLst", 0, 1]],
  },
};

const kids = (el: Element, name?: string) => [...el.children].filter((c) => !name || c.localName === name);

function violations(el: Element, model: Model): string[] {
  const names = kids(el).map((c) => c.localName);
  const order = model.map(([n]) => n);
  const out = names.filter((n) => !order.includes(n)).map((n) => `${el.localName}: ${n} not allowed`);
  const ranks = names.filter((n) => order.includes(n)).map((n) => order.indexOf(n));
  ranks.forEach((r, i) => { if (i && r < ranks[i - 1]) out.push(`${el.localName}: ${order[r]} after ${order[ranks[i - 1]]}`); });
  for (const [n, min, max] of model) {
    const count = names.filter((x) => x === n).length;
    if (count < min || count > max) out.push(`${el.localName}: ${count} × ${n}`);
  }
  return out;
}

async function plotArea(spec: DiagramSpec): Promise<Element> {
  const nc = chartSpecToNativeChart(spec, midnightExecutive())!;
  const { chartXml } = await buildNativeChartParts(nc, nativeChartRect(spec)!);
  const doc = new new JSDOM("").window.DOMParser().parseFromString(chartXml, "application/xml");
  return doc.getElementsByTagName("c:plotArea")[0];
}

const XY_TWO_LINES: DiagramSpec = { ...XY, xychart: { ...XY.xychart!, series: [...XY.xychart!.series, { kind: "line", name: "目標", values: [50, 60, 70, 80] }] } };
/** #1062: every setting that writes its own labels, point fills or hidden series. */
const rich = (set: Partial<NonNullable<DiagramSpec["xychart"]>>): DiagramSpec => ({ ...XY, xychart: { ...XY.xychart!, labels: true, highlight: ["Q2"], ...set } });
const kindOf = (kind: "bar" | "area") => XY.xychart!.series.map((s) => ({ ...s, kind }));
const SCATTER = (sized: boolean): DiagramSpec => ({
  ...PIE, type: "scatter", nodes: [],
  scatter: {
    xlabel: "x", ylabel: "y", highlight: ["a"],
    series: ["p", "q"].map((name, i) => ({ name, points: [{ label: i ? "b" : "a", x: i, y: -i, ...(sized ? { size: 3 } : {}) }, { label: "", x: 4 + i, y: 2, ...(sized ? { size: 1 } : {}) }] })),
  },
});
const CASES: [string, DiagramSpec, string[]][] = [
  ["pie", PIE, ["pieChart"]],
  ["bar", XY_BAR_ONLY, ["barChart"]],
  ["line", XY_LINE_ONLY, ["lineChart"]],
  ["bar + 2 lines", XY_TWO_LINES, ["barChart", "lineChart", "lineChart"]],
  ["radar", RADAR, ["radarChart"]],
  ["stacked bars + line", rich({ style: "stacked" }), ["barChart", "lineChart"]],
  ["100 % sideways", rich({ style: "percent", horizontal: true, series: kindOf("bar") }), ["barChart"]],
  ["waterfall", rich({ style: "waterfall", totals: ["Q1"], series: kindOf("bar").slice(0, 1) }), ["barChart"]],
  ["area", rich({ series: kindOf("area") }), ["areaChart"]],
  ["doughnut", { ...PIE, pie: { style: "doughnut", center: "100", highlight: ["製品A"] } }, ["doughnutChart"]],
  ["scatter", SCATTER(false), ["scatterChart"]],
  ["bubble", SCATTER(true), ["bubbleChart"]],
  // #1126: second axes, names at line ends, targets, ranges
  ["bars + a line on the right axis", rich({ ylabel2: "%", series: XY.xychart!.series.map((s) => (s.kind === "line" ? { ...s, axis: "right" as const } : s)) }), ["barChart", "lineChart"]],
  ["names at the line ends", { ...XY_LINE_ONLY, xychart: { ...XY_LINE_ONLY.xychart!, legend: "end", labels: true } }, ["lineChart"]],
  ["bars with a target", rich({ series: [...kindOf("bar").slice(0, 1), { kind: "target", name: "t", values: XY.xychart!.categories.map(() => 40) }] }), ["barChart"]],
  ["two bars with a target", rich({ series: [...kindOf("bar").slice(0, 2), { kind: "target", name: "t", values: XY.xychart!.categories.map(() => 40) }] }), ["barChart", "barChart"]],
  ["range", rich({ style: "range", series: [10, 30].map((v) => ({ kind: "bar" as const, name: String(v), values: XY.xychart!.categories.map(() => v) })) }), ["barChart"]],
  ["100 % area", rich({ style: "percent", series: kindOf("area") }), ["areaChart"]],
];

const VALUE_AXIS: Model = [["axId", 1, 1], ["scaling", 1, 1], ["delete", 0, 1], ["axPos", 1, 1], ["majorGridlines", 0, 1], ["minorGridlines", 0, 1], ["title", 0, 1], ["numFmt", 0, 1], ["majorTickMark", 0, 1], ["minorTickMark", 0, 1], ["tickLblPos", 0, 1], ["spPr", 0, 1], ["txPr", 0, 1], ["crossAx", 1, 1], ["crosses", 0, 1], ["crossesAt", 0, 1], ["crossBetween", 0, 1], ["majorUnit", 0, 1], ["minorUnit", 0, 1], ["dispUnits", 0, 1], ["extLst", 0, 1]];

/** The children of a series' labels and of one point's label (Group_DLbls / Group_DLbl). */
const LABEL: Model = [["numFmt", 0, 1], ["spPr", 0, 1], ["txPr", 0, 1], ["dLblPos", 0, 1], ["showLegendKey", 0, 1], ["showVal", 0, 1], ["showCatName", 0, 1], ["showSerName", 0, 1], ["showPercent", 0, 1], ["showBubbleSize", 0, 1], ["separator", 0, 1]];
const LABELS: Model = [["dLbl", 0, N], ...LABEL, ["showLeaderLines", 0, 1], ["leaderLines", 0, 1], ["extLst", 0, 1]];
const POINT_LABEL: Model = [["idx", 1, 1], ["layout", 0, 1], ["tx", 0, 1], ...LABEL, ["extLst", 0, 1]];

describe("#942: native chart XML follows the Open XML schema", () => {
  for (const [name, spec, groups] of CASES) {
    it(`${name}: chart groups and series have only allowed children, in schema order`, async () => {
      const found = kids(await plotArea(spec)).filter((c) => c.localName in MODELS);
      expect(found.map((c) => c.localName)).toEqual(groups);
      const bad = found.flatMap((g) => [
        ...violations(g, MODELS[g.localName].group),
        ...kids(g, "ser").flatMap((s) => violations(s, MODELS[g.localName].ser)),
        ...kids(g, "ser").flatMap((s) => kids(s, "dLbls")).flatMap((l) => [...violations(l, LABELS), ...kids(l, "dLbl").flatMap((p) => violations(p, POINT_LABEL))]),
      ]);
      expect(bad).toEqual([]);
    });

    it(`${name}: a value axis has only allowed children, in schema order`, async () => {
      expect(kids(await plotArea(spec), "valAx").flatMap((a) => violations(a, VALUE_AXIS))).toEqual([]);
    });

    it(`${name}: every axId used by a chart group is an axis of the plot area`, async () => {
      const area = await plotArea(spec);
      const ids = (els: Element[]) => els.flatMap((e) => kids(e, "axId").map((a) => a.getAttribute("val")));
      const axes = ids(kids(area).filter((c) => /Ax$/.test(c.localName)));
      expect(ids(kids(area).filter((c) => c.localName in MODELS)).filter((id) => !axes.includes(id))).toEqual([]);
    });
  }

  it("lines are plotted as they are (grouping standard), and markers survive the reordering", async () => {
    const lines = kids(await plotArea(XY_TWO_LINES), "lineChart");
    expect(lines.map((l) => kids(l, "grouping")[0].getAttribute("val"))).toEqual(["standard", "standard"]);
    const radar = kids(await plotArea(RADAR), "radarChart");
    for (const s of [...lines, ...radar].flatMap((g) => kids(g, "ser")))
      expect(kids(kids(s, "marker")[0], "symbol")[0].getAttribute("val")).toBe("circle");
  });
});
