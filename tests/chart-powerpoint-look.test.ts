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
import { cross, inked } from "../src/engine/xychart-labels";
import { rightRange, xychartRange } from "../src/engine/xychart-data";
import { lostTexts } from "../src/engine/figure-lost-text";
import { chartSpecToNativeChart, nativeChartRect } from "../src/engine/pptx-native-chart";
import { buildNativeChartParts } from "../src/engine/pptx-native-chart-parts";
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
