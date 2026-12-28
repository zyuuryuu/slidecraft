/**
 * chart-powerpoint-look.test.ts — what a review in the real PowerPoint 2021 found in charts: numbers nobody can match to
 * their series, numbers on gridlines, a "-" for every hidden tick, a bar below 0 for the value 0, cut numbers on a ring.
 */
import { describe, it, expect } from "vitest";
import { midnightExecutive } from "../src/engine/theme";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { computeXychartLayout, type XychartLayout } from "../src/engine/diagram-xychart";
import { computePieLayout } from "../src/engine/diagram-pie";
import { estTextWidth, fitTransform, type Box } from "../src/engine/draw-target";
import { along, cross, inked, plateOf } from "../src/engine/xychart-labels";
import { rangeOnPlot, rightRange, xychartRange } from "../src/engine/xychart-data";
import { lostTexts } from "../src/engine/figure-lost-text";
import { chartSpecToNativeChart, nativeChartRect } from "../src/engine/pptx-native-chart";
import { buildNativeChartParts } from "../src/engine/pptx-native-chart-parts";
import { dimColor, highlightFirst } from "../src/engine/series-colors";
import { endColor } from "../src/engine/xychart-marks-paint";
import { contrastRatio } from "../src/engine/layout-block-paint";
import type { Laid } from "../src/engine/layout-block-flex";
import { layoutBlock } from "../src/engine/layout-block-tighten";
import { parseLayoutBlock } from "../src/engine/layout-block-parse";
import { chartViolations } from "./helpers/office-rules";

const theme = midnightExecutive();
const spec = (body: string) => parseDiagramYaml(`type: xychart\nnodes: []\nxychart:\n${body.trim().split("\n").map((l) => `  ${l}`).join("\n")}\n`)!;
const lay = (body: string): XychartLayout => computeXychartLayout(spec(body), 0.8);
const native = async (body: string) => {
  const s = spec(body);
  return (await buildNativeChartParts(chartSpecToNativeChart(s, theme)!, nativeChartRect(s)!)).chartXml;
};
const series = (xml: string, name: string) => (xml.match(/<c:ser>[\s\S]*?<\/c:ser>/g) ?? []).find((s) => s.includes(`<c:v>${name}</c:v>`))!;

const PLAN = `labels: true
categories: [Q1, Q2, Q3, Q4]
series:
  - {kind: bar, name: 実績, values: [12, 15, 16, 18]}
  - {kind: line, name: 計画, values: [11, 14, 17, 19]}`;
const RATE = `labels: true
ymin2: 0
ymax2: 12
categories: ["2022", "2023", "2024", "2025", "2026"]
series:
  - {kind: bar, name: 売上, values: [82, 95, 110, 126, 144]}
  - {kind: line, name: 利益率, axis: right, values: [4.1, 4.8, 6.2, 7.5, 8.9]}`;
const TWO_BANDS = RATE.replace("ymin2: 0\nymax2: 12\n", "");
const GOAL = `labels: true
lines: [{value: 120, label: 目標}]
growth: {}
categories: ["2022", "2023", "2024", "2025", "2026"]
series:
  - {kind: bar, name: 売上, values: [82, 95, 110, 126, 144]}`;

describe("numbers of bars and lines", () => {
  it.each([["PLAN", PLAN], ["RATE", RATE], ["GOAL", GOAL]])("%s: all bars have theirs at the same place", (_n, body) => {
    const ofBars = lay(body).values.filter((v) => v.of?.si === 0);
    expect(ofBars.length).toBeGreaterThan(3);
    expect(new Set(ofBars.map((v) => v.place ?? "outEnd")).size).toBe(1);
  });

  it("a line's number is in its line's colour, on a ground of its own where it lies over a bar", async () => {
    const l = lay(RATE);
    const ofLine = l.values.filter((v) => v.of?.si === 1);
    for (const v of ofLine) {
      expect(v.says?.color).toBe(l.polylines[0].color);
      expect(!!v.plate).toBe(l.bars.some((b) => cross(inked(v), b)));
    }
    expect(ofLine.every((v) => v.plate)).toBe(true);
    const labels = series(await native(RATE), "利益率").match(/<c:dLbl>[\s\S]*?<\/c:dLbl>/g)!;
    expect(labels).toHaveLength(5);
    for (const d of labels) expect(d).toMatch(/<c:spPr><a:solidFill>/);
  });

  it("a line over bars has an edge in the page's colour; one above them has none", async () => {
    expect(lay(RATE).polylines[0].over).toBe(true);
    expect(series(await native(RATE), "利益率")).toContain("<a:glow ");
    expect(lay(TWO_BANDS).polylines[0].over).toBeUndefined();
    expect(series(await native(TWO_BANDS), "利益率")).not.toContain("<a:glow ");
  });

  it("no gridlines where the values are written, in both forms", async () => {
    expect(lay(PLAN).grid).toBe(false);
    expect(await native(PLAN)).not.toContain("<c:majorGridlines>");
    const bare = PLAN.replace("labels: true\n", "");
    expect(lay(bare).grid).toBe(true);
    expect(await native(bare)).toContain("<c:majorGridlines>");
  });
});

describe("the ticks of the right axis", () => {
  it("hide none above 0 on an axis that goes below 0, and use no condition there", async () => {
    for (const values of ["4.1, 4.8, 6.2, 7.5, 8.9", "2, 3, 4, 5, 6", "31, 36, 44, 52, 58", "0.2, 0.5, 0.9, 0.4, 1", "95, 96, 97, 97, 98", "5, 5, 5, 5, 5"]) {
      const body = TWO_BANDS.replace("4.1, 4.8, 6.2, 7.5, 8.9", values);
      const r = rightRange(spec(body).xychart!)!;
      const nums = values.split(",").map(Number);
      expect(r.ymin >= 0 || r.shownFrom! <= r.step * 1.001, values).toBe(true);
      expect([r.shownFrom! <= Math.min(...nums), r.ymax >= Math.max(...nums)], values).toEqual([true, true]);
      expect((r.shownFrom! - r.ymin) / (r.ymax - r.ymin), values).toBeGreaterThan(0.6); // the lines stay above the bars
      expect(chartViolations(await native(body)).filter((v) => v.includes("条件つき")), values).toEqual([]);
    }
  });

  it("a rate below 0 is on an ordinary axis", () => {
    const x = spec(TWO_BANDS.replace("4.1,", "-4.1,")).xychart!;
    expect(xychartRange(x).shownTo).toBeUndefined();
    expect(rightRange(x)!.shownFrom).toBeUndefined();
  });
});

describe("single marks", () => {
  it("the value 0 has no bar, and its number stays; a small value stands on its side of the 0 line", () => {
    const l = lay(`labels: true\ncategories: [a, b, c]\nseries:\n  - {kind: bar, name: s, values: [0, 6000, 1]}`);
    expect(l.bars).toHaveLength(2);
    expect(l.values.map((v) => v.text)).toEqual(["0", "6,000", "1"]);
    for (const b of l.bars) expect(b.y + b.h).toBeLessThanOrEqual(l.yBase + 1e-9);
  });

  it("a target line says its value once", () => {
    const text = (label: string) => lay(GOAL.replace("label: 目標", `label: ${label}`)).marks!.lines[0].label!.text;
    expect([text("目標"), text("目標 120"), text("１２０億円"), text("2026年の目標")]).toEqual(["目標 120", "目標 120", "１２０億円", "2026年の目標 120"]);
  });

  it("the names of a range's two series are not reported as lost", () => {
    const range = (style: string) => lostTexts(spec(`style: ${style}\nhorizontal: true\nlabels: true\ncategories: [A, B]\nseries:\n  - {kind: bar, name: 下限, values: [1, 2]}\n  - {kind: bar, name: 上限, values: [3, 4]}`));
    expect(range("range")).toEqual([]);
  });

  it("a target is an error bar without an end cap, so its edges are sharp", async () => {
    const xml = await native(`horizontal: true\nlabels: true\nymax: 100\ncategories: [a, b]\nseries:\n  - {kind: bar, name: 達成率, values: [92, 78]}\n  - {kind: target, name: 目標, values: [90, 85]}`);
    expect(xml).not.toContain("<a:gradFill");
    expect(series(xml, "目標")).toMatch(/<c:errBars><c:errBarType val="minus"\/><c:errValType val="fixedVal"\/><c:noEndCap val="1"\/>/);
  });
});

describe("a small ring", () => {
  const RING = parseDiagramYaml(`type: pie\npie: {style: doughnut}\nnodes:\n  - {id: a, label: 関東, value: 45}\n  - {id: b, label: 関西, value: 38}\n  - {id: c, label: 中部, value: 17}\n`)!;
  const region: Box = { x: 8.7, y: 2.4, w: 3.8, h: 1.55 };

  it("has numbers of 9pt or more that fit on it", () => {
    const l = computePieLayout(RING, 0.8, region);
    const { scale } = fitTransform(l.bbox, region);
    expect(10 * scale).toBeGreaterThanOrEqual(9);
    expect(l.r - l.hole!.r).toBeGreaterThan(estTextWidth("45%", 10) / 72);
  });

  it("says each share once in the native chart, at the size and place of the painter's", () => {
    const nc = chartSpecToNativeChart(RING, theme, region)!;
    expect(nc.options).toMatchObject({ showPercent: true, showValue: false, holeSize: 38 });
    expect(nc.options.layout).toBeDefined();
  });
});

describe("the second look", () => {
  const LINES = `highlight: [関西]
legend: end
categories: ["2021", "2022", "2023"]
series:
  - {kind: line, name: 関東, values: [1.8, 2.0, 2.1]}
  - {kind: line, name: 関西, values: [0.4, 1.1, 2.9]}
  - {kind: line, name: 中部, values: [0.9, 1.0, 1.0]}`;
  const dark = { ...theme, diagram_style: { ...theme.diagram_style, slide_bg: "#242428" } };

  it("the highlighted line takes the first colour, in both forms", async () => {
    const palette = ["#E3A63A", "#A39E97", "#8F6D32"];
    const l = computeXychartLayout(spec(LINES), 0.8, undefined, palette);
    expect(l.polylines.map((p) => p.color)).toEqual(["#A39E97", "#E3A63A", "#8F6D32"]);
    const themed = { ...theme, figure: { series: palette } } as unknown as typeof theme;
    expect(chartSpecToNativeChart(spec(LINES), themed)!.options.chartColors![1]).toBe("E3A63A");
    expect(highlightFirst(palette, [true, true, true])).toBe(palette);
  });

  it("what is out of the highlight stays visible on a dark page, and weaker than the highlight", () => {
    for (const c of ["#8F6D32", "#A39E97", "#E3A63A"]) expect(contrastRatio(dimColor(c, dark), "#242428")).toBeGreaterThanOrEqual(2.2);
    expect(contrastRatio(dimColor("#E3A63A", dark), "#242428")).toBeLessThan(contrastRatio("#E3A63A", "#242428") / 2);
  });

  it("a number in a line's colour is moved toward the text colour as far as small text needs", () => {
    expect(contrastRatio(endColor("#A39E97", false, dark), "#242428")).toBeGreaterThanOrEqual(10);
    expect(endColor("#A39E97", true, dark)).not.toBe(endColor("#A39E97", false, dark));
  });

  it("the arrow of a note does not run over the number of its own point", () => {
    const l = lay(`labels: true
notes:
  - {at: 4月, text: "4月に値上げ\\n1.8ポイント悪化"}
  - {at: 6月, text: "6月から献立を増やす\\n8月に最も低くなる"}
categories: [1月, 2月, 3月, 4月, 5月, 6月, 7月, 8月]
series:
  - {kind: line, name: 解約率, values: [3.1, 3.0, 3.4, 5.2, 4.8, 3.6, 2.9, 2.4]}`);
    expect(l.marks!.notes).toHaveLength(2);
    for (const n of l.marks!.notes) for (const v of l.values) expect(along(n.from, n.to).some((q) => cross(q, inked(v))), v.text).toBe(false);
  });

  it("the ground of a line's number does not cut into the end of a bar", () => {
    const l = lay(PLAN);
    const plates = l.values.filter((v) => v.plate).map(plateOf);
    expect(plates.length).toBeGreaterThan(0);
    for (const p of plates) for (const b of l.bars) if (cross(p, b)) expect(p.y).toBeGreaterThanOrEqual(b.y);
  });

  it("a target's mark, whose length stays when the chart is made smaller, keeps off the bars beside it at half the size", async () => {
    const one = "labels: true\nhorizontal: true\nymax: 100\ncategories: [a, b, c]\nseries:\n  - {kind: bar, name: 実績, values: [92, 78, 64]}\n  - {kind: target, name: 目標, values: [90, 85, 80]}";
    for (const body of [one, one.replace("  - {kind: target", "  - {kind: bar, name: 前年, values: [80, 70, 66]}\n  - {kind: target")]) {
      const l = lay(body);
      const [, own, below] = [0, 1, 2].map((ci) => l.bars.filter((_, i) => i % 3 === ci));
      const mark = l.marks!.targets[1];
      const middle = mark.y + mark.h / 2;
      expect(mark.h).toBeGreaterThanOrEqual(Math.max(...own.map((b) => b.h))); // over the whole bar
      expect(mark.h).toBeLessThan(Math.min(...below.map((b) => b.y)) - middle); // half its length at half the size
      expect(chartSpecToNativeChart(spec(body), theme)!.type).toBe(body === one ? "bar" : "combo");
    }
  });

  it("a bar of 0 says 0 in a chart without written values, in both forms", async () => {
    const body = "categories: [北部, 市外]\nseries:\n  - {kind: bar, name: 想定, values: [2900, 1100]}\n  - {kind: bar, name: 定員, values: [2100, 0]}";
    expect(lay(body).values.map((v) => v.text)).toEqual(["0"]);
    const xml = await native(body);
    expect(series(xml, "想定")).not.toContain('<c:showVal val="1"/>');
    const labels = series(xml, "定員").match(/<c:dLbl>[\s\S]*?<\/c:dLbl>/g)!;
    expect(labels).toHaveLength(1);
    expect(labels[0]).toMatch(/<c:idx val="1"\/>[\s\S]*<c:dLblPos val="outEnd"\/>[\s\S]*<c:showVal val="1"\/>/);
    expect(series(xml, "定員").match(/<c:showVal val="1"\/>/g)).toHaveLength(1);
    expect(lay(body.replace("categories", "ymin: 100\ncategories")).values).toEqual([]);
  });

  it("a small plain chart keeps its text at 11pt or more, with fewer ticks, the same in both forms", async () => {
    const body = "categories: [\"2023\", \"2024\", \"2025\", \"2026\"]\nseries:\n  - {kind: line, name: 客単価, values: [820, 850, 910, 960]}";
    const region: Box = { x: 8.6, y: 4.7, w: 3.57, h: 1.78 };
    const l = computeXychartLayout(spec(body), 0.8, region);
    expect(9 * fitTransform(l.bbox, region).scale).toBeGreaterThanOrEqual(11);
    expect(l.yticks.map((t) => t.label)).toEqual(["0", "500", "1,000"]);
    expect(chartSpecToNativeChart(spec(body), theme, region)!.options).toMatchObject({ valAxisMaxVal: 1000, valAxisMajorUnit: 500 });
    expect(rangeOnPlot(spec(body).xychart, 3)).toEqual(xychartRange(spec(body).xychart));
  });
});

describe("the text of a layout block", () => {
  const block = (text: string, w: number) => layoutBlock(parseLayoutBlock(`<div><p>${text}</p></div>`).root!, { x: 0, y: 0, w, h: 3 }, { basePt: 20, issues: [] });
  const textOf = (l: Laid): Laid => (l.node.t === "text" ? l : textOf(l.kids[0]));

  it("does not end with a line of one character", () => {
    const text = "あ".repeat(25);
    const l = textOf(block(text, (12 * 20) / 72 + 0.01)); // 12 characters a line, one left over
    expect(l.lines!.map((s) => s.length)).toEqual([11, 11, 3]);
    expect(l.w).toBeCloseTo((12 * 20) / 72 + 0.01, 6);
    expect(l.spare).toBeGreaterThan(0);
  });

  it("stays as it was when the last line is long enough, or a narrower box would need one more line", () => {
    expect(textOf(block("あ".repeat(27), (12 * 20) / 72 + 0.01)).spare).toBeUndefined();
    expect(textOf(block("ああああ", (3 * 20) / 72 + 0.01)).lines).toEqual(["あああ", "あ"]);
  });
});
