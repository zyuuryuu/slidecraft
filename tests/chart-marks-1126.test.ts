/**
 * chart-marks-1126.test.ts — #1126: a second value axis, names at the line ends, lines at a value, targets per bar,
 * ranges, the growth arrow and notes on points; #1129: the numbers of bars and lines keep apart. The shapes, the
 * native chart, the diagnostics and the form say the same.
 */
import { describe, it, expect } from "vitest";
import { JSDOM } from "jsdom";
import { midnightExecutive } from "../src/engine/theme";
import { diagramSpecToYaml, canSerializeToMermaid } from "../src/engine/diagram-serialize";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import type { DiagramSpec } from "../src/engine/schema";
import { computeXychartLayout, paintXychart, type XychartLayout } from "../src/engine/diagram-xychart";
import { estTextWidth, type Box, type DrawTarget } from "../src/engine/draw-target";
import { inked } from "../src/engine/xychart-labels";
import { rightRange, xychartRange } from "../src/engine/xychart-data";
import { chartIssues } from "../src/engine/chart-axis-check";
import { parseMd } from "../src/engine/md-parser";
import { chartSpecToNativeChart, nativeChartRect } from "../src/engine/pptx-native-chart";
import { buildNativeChartParts } from "../src/engine/pptx-native-chart-parts";
import { officeChartParts } from "../src/engine/pptx-native-office";
import { chartViolations } from "./helpers/office-rules";
import { deleteChartRow, insertChartRow, readChartTables, setChartCell } from "../src/engine/chart-table-edit";

const theme = midnightExecutive();
const yaml = (body: string) => `type: xychart\nnodes: []\nxychart:\n${body.trim().split("\n").map((l) => `  ${l}`).join("\n")}\n`;
const spec = (body: string): DiagramSpec => parseDiagramYaml(yaml(body))!;
const issues = (body: string) => chartIssues(parseMd(`# a\n\n---\n\n# b\n\n\`\`\`diagram\n${yaml(body)}\`\`\`\n`).slides[1]).map((i) => i.message);

const TWO_AXES = `labels: true
ylabel: 売上（億円）
ylabel2: 利益率（%）
categories: [2022, 2023, 2024, 2025, 2026]
series:
  - {kind: bar, name: 売上, values: [82, 95, 110, 126, 144]}
  - {kind: line, axis: right, name: 利益率, values: [4.1, 4.8, 6.2, 7.5, 8.9]}`;
const ENDS = `highlight: [関西]
legend: end
categories: [2024, 2025, 2026]
series:
  - {kind: line, name: 関東, values: [2.2, 2.2, 2.3]}
  - {kind: line, name: 関西, values: [1.6, 2.2, 2.35]}
  - {kind: line, name: 中部, values: [1.1, 1.0, 1.0]}`;
const GROWTH = `labels: true
growth: {}
lines: [{value: 120, label: 目標}]
categories: [2022, 2023, 2024, 2025, 2026]
series:
  - {kind: bar, name: 売上, values: [82, 95, 110, 126, 144]}`;
const RANGE = `horizontal: true
style: range
labels: true
categories: [A社, B社, C社]
series:
  - {kind: bar, name: 下限, values: [220, 180, 300]}
  - {kind: bar, name: 上限, values: [340, 440, 360]}`;
const TARGETS = `horizontal: true
labels: true
ymax: 100
categories: [営業, 製造, 配送]
series:
  - {kind: bar, name: 達成率, values: [92, 78, 64]}
  - {kind: target, name: 目標, values: [90, 85, 80]}`;
const NOTES = `labels: true
notes: [{at: 4月, text: 4月に値上げ}]
categories: [1月, 2月, 3月, 4月, 5月, 6月]
series:
  - {kind: line, name: 解約率, values: [3.1, 3.0, 3.4, 5.2, 4.8, 3.6]}`;
const NEAR = `labels: true
xlabel: 四半期
categories: [Q1, Q2, Q3, Q4]
series:
  - {kind: bar, name: 実績, values: [12, 15, 16, 18]}
  - {kind: line, name: 計画, values: [11, 14, 17, 19]}`;
const ALL = { TWO_AXES, ENDS, GROWTH, RANGE, TARGETS, NOTES, NEAR };
const REGIONS: Record<string, Box | undefined> = { slide: undefined, half: { x: 6.8, y: 1.6, w: 5.8, h: 4.6 }, wide: { x: 0.6, y: 1.6, w: 12, h: 4.8 } };

/** Every text the painter writes, as the box its words take. */
function written(s: DiagramSpec, region?: Box): { text: string; ink: Box }[] {
  const out: { text: string; ink: Box }[] = [];
  const t: DrawTarget = {
    background() {}, beginGroup() {}, endGroup() {}, wedge() {}, line() {}, shape() {},
    text: (runs, b, o) => runs.forEach((r, i) => {
      const h = r.fontSize / 72;
      const w = Math.min(estTextWidth(r.text, r.fontSize) / 72, b.w);
      const x = o.align === "left" ? b.x : o.align === "right" ? b.x + b.w - w : b.x + (b.w - w) / 2;
      out.push({ text: r.text, ink: { x, y: b.y + (b.h - h * runs.length) / 2 + h * i, w, h } });
    }),
  };
  paintXychart(t, computeXychartLayout(s, 0.8, region), theme);
  return out;
}
const over = (a: Box, b: Box, by = 0.01) => Math.min(a.x + a.w - b.x, b.x + b.w - a.x) > by && Math.min(a.y + a.h - b.y, b.y + b.h - a.y) > by;

const lay = (body: string): XychartLayout => computeXychartLayout(spec(body), 0.8);
async function native(body: string) {
  const s = spec(body);
  const nc = chartSpecToNativeChart(s, theme)!;
  const parts = await buildNativeChartParts(nc, nativeChartRect(s)!);
  const dom = (xml: string) => new (new JSDOM("").window.DOMParser)().parseFromString(xml, "application/xml");
  return { nc, parts, xml: parts.chartXml, doc: dom(parts.chartXml), drawing: parts.drawingXml ? dom(parts.drawingXml) : undefined };
}
const all = (d: Document | Element, tag: string) => [...d.getElementsByTagName(tag)];
const val = (e: Element, tag: string) => e.getElementsByTagName(tag)[0]?.getAttribute("val");

describe("#1129, #1126: texts of a chart keep apart", () => {
  for (const [name, body] of Object.entries(ALL)) for (const [where, region] of Object.entries(REGIONS)) {
    it(`${name} (${where}): no two texts lie on each other`, () => {
      const texts = written(spec(body), region);
      const hits = texts.flatMap((a, i) => texts.slice(i + 1).filter((b) => over(a.ink, b.ink)).map((b) => `${a.text} × ${b.text}`));
      expect(hits).toEqual([]);
    });
  }

  it("a value that touches nothing stays where it was", () => {
    const far = lay(NEAR.replace("[11, 14, 17, 19]", "[3, 4, 5, 6]"));
    expect(far.values.filter((v) => v.place)).toEqual([]);
    expect(lay(NEAR).values.some((v) => v.place)).toBe(true);
  });

  it("the native chart puts the same values in the same places", async () => {
    const moved = lay(NEAR).values.filter((v) => v.place);
    const { nc } = await native(NEAR);
    for (const v of moved) {
      const [name] = [spec(NEAR).xychart!.series[v.of!.si].name];
      const i = nc.data.findIndex((d) => d.name === name);
      expect(nc.series![i].labels!.pointPositions![v.of!.ci]).toBe(v.place);
    }
  });
});

describe("#1126 second axis", () => {
  it("each axis has its own range and numbers, and its lines are read there", () => {
    const x = spec(TWO_AXES).xychart!;
    expect(xychartRange(x).ymax).toBeGreaterThan(144);
    expect(rightRange(x)!.ymax).toBeLessThan(20);
    const l = lay(TWO_AXES);
    expect(l.right!.name).toBe("利益率（%）");
    // bars and the line do not run through each other
    expect(Math.max(...l.polylines[0].pts.map((p) => p.y))).toBeLessThan(Math.min(...l.bars.map((b) => b.y)));
  });

  it("the native chart has the same two ranges and a line on the second pair of axes", async () => {
    const x = spec(TWO_AXES).xychart!;
    const { doc, drawing } = await native(TWO_AXES);
    const axes = all(doc, "c:valAx");
    expect(axes.map((a) => [Number(val(a, "c:min")), Number(val(a, "c:max"))])).toEqual([xychartRange(x), rightRange(x)!].map((r) => [r.ymin, r.ymax]));
    expect(axes.map((a) => val(a, "c:delete"))).toEqual(["0", "0"]);
    expect(val(axes[1], "c:crosses")).toBe("max");
    const own = all(all(doc, "c:lineChart")[0], "c:axId").map((a) => a.getAttribute("val"));
    expect(own).toContain(val(axes[1], "c:axId"));
    expect(all(drawing!, "a:t").map((t) => t.textContent)).toEqual(["売上（億円）", "利益率（%）"]);
  });
});

describe("#1126 names at the line ends", () => {
  it("replace the legend, in the order of the lines, and say the last value", () => {
    const l = lay(ENDS);
    expect(l.legend).toEqual([]);
    expect(l.marks!.ends.map((e) => e.text)).toEqual(["関東 2.30", "関西 2.35", "中部 1.00"]);
    const y = Object.fromEntries(l.marks!.ends.map((e) => [e.si, e.y]));
    expect(y[1]).toBeLessThan(y[0]);
    expect(y[0]).toBeLessThan(y[2]);
  });

  it("are labels of the last points in the native chart, which has no legend", async () => {
    const { doc } = await native(ENDS);
    expect(all(doc, "c:legend")).toEqual([]);
    const named = all(doc, "c:dLbl").filter((d) => val(d, "c:showSerName") === "1");
    expect(named.map((d) => val(d, "c:idx"))).toEqual(["2", "2", "2"]);
  });
});

describe("#1126 growth arrow and lines at a value", () => {
  it("the arrow says the change from the first to the last category", () => {
    const l = lay(GROWTH);
    expect(l.marks!.growth!.pill.text).toBe("+76%");
    expect(l.marks!.lines[0].label!.text).toBe("目標 120");
  });

  it("the arrow runs above every bar and number between its ends", () => {
    const l = lay(GROWTH);
    const { from, to } = l.marks!.growth!;
    for (const b of [...l.bars, ...l.values.map(inked)]) {
      const x = Math.min(to.x, Math.max(from.x, b.x + b.w / 2));
      expect(from.y + ((to.y - from.y) * (x - from.x)) / (to.x - from.x)).toBeLessThanOrEqual(b.y + 1e-6);
    }
  });

  it("the axis reaches a line that lies above every bar", () => {
    expect(xychartRange(spec(GROWTH.replace("120", "200")).xychart!).ymax).toBeGreaterThanOrEqual(200);
  });

  it("the native chart holds both as shapes inside the chart, at the painter's places", async () => {
    const l = lay(GROWTH);
    const { drawing, xml, parts } = await native(GROWTH);
    expect(xml).toContain("<c:userShapes r:id=");
    expect(parts.chartRelsXml).toContain("relationships/chartUserShapes");
    expect(all(drawing!, "a:t").map((t) => t.textContent)).toEqual(["目標 120", "+76%"]);
    const anchor = all(drawing!, "cdr:relSizeAnchor")[0];
    const at = (tag: string, k: number) => Number(all(anchor, tag)[k].textContent);
    const { minX, maxX, minY, maxY } = l.bbox;
    expect(minX + at("cdr:x", 0) * (maxX - minX)).toBeCloseTo(l.x0, 3);
    expect(minX + at("cdr:x", 1) * (maxX - minX)).toBeCloseTo(l.x1, 3);
    expect(minY + at("cdr:y", 0) * (maxY - minY)).toBeCloseTo(l.marks!.lines[0].from.y, 3);
  });

  it("the plot area of the native chart is the painter's", async () => {
    const l = lay(GROWTH);
    const { doc } = await native(GROWTH);
    const box = all(all(doc, "c:plotArea")[0], "c:manualLayout")[0];
    const { minX, maxX, minY, maxY } = l.bbox;
    expect(minX + Number(val(box, "c:x")) * (maxX - minX)).toBeCloseTo(l.x0, 3);
    expect(Number(val(box, "c:w")) * (maxX - minX)).toBeCloseTo(l.x1 - l.x0, 3);
    expect(minY + Number(val(box, "c:y")) * (maxY - minY)).toBeCloseTo(l.yTop, 3);
    expect(Number(val(box, "c:h")) * (maxY - minY)).toBeCloseTo(l.yBot - l.yTop, 3);
  });
});

describe("#1126 ranges and targets", () => {
  it("a range bar runs from low to high, on an axis that need not start at 0", () => {
    const l = lay(RANGE);
    expect(l.bars).toHaveLength(3);
    expect(xychartRange(spec(RANGE).xychart!).ymin).toBeGreaterThan(0);
    expect(l.values.map((v) => v.text)).toEqual(["220〜340", "180〜440", "300〜360"]);
  });

  it("the native range stands on a base without a fill that the legend does not name", async () => {
    const { nc, doc } = await native(RANGE);
    expect(nc.data.map((d) => [d.name, d.values])).toEqual([["下限", [220, 180, 300]], ["幅", [120, 260, 60]]]);
    expect(nc.series![0].hidden).toBe(true);
    expect(all(doc, "c:legend")).toEqual([]);
  });

  it("a target's mark ends at its value; the sheet of the native chart holds that value", async () => {
    const l = lay(TARGETS);
    const share = (v: number) => l.x0 + (v / 100) * (l.x1 - l.x0);
    expect(l.marks!.targets.map((t) => +(t.x + t.w).toFixed(4))).toEqual([90, 85, 80].map((v) => +share(v).toFixed(4)));
    const { nc } = await native(TARGETS);
    expect(nc.data[1]).toMatchObject({ name: "目標", values: [90, 85, 80] });
    const { size, back, widthPt } = nc.series![1].mark!;
    expect(back).toBe(true);
    expect(share(85) - share(85 - size)).toBeCloseTo(l.marks!.targets[1].w, 4);
    expect(widthPt / 72).toBeCloseTo(l.marks!.targets[1].h, 6);
  });

  it("beside several bars the marks have a pair of axes of their own, with the same range", async () => {
    const { doc } = await native(TARGETS.replace("  - {kind: target", "  - {kind: bar, name: 前年, values: [80, 70, 66]}\n  - {kind: target"));
    const [a, b] = all(doc, "c:valAx");
    expect([val(a, "c:min"), val(a, "c:max")]).toEqual([val(b, "c:min"), val(b, "c:max")]);
    expect(val(b, "c:delete")).toBe("1");
  });
});

describe("#1126 notes", () => {
  it("point at the value of their category without covering a number or the line", () => {
    const l = lay(NOTES);
    const [n] = l.marks!.notes;
    const p = l.polylines[0].pts[3];
    expect(Math.hypot(n.to.x - p.x, n.to.y - p.y)).toBeLessThan(0.1);
    for (const v of l.values) expect(over(n.box, inked(v))).toBe(false);
    for (const q of l.polylines[0].pts) expect(over(n.box, { x: q.x, y: q.y, w: 0, h: 0 }, -0.001)).toBe(false);
  });
});

describe("#1126 as Office reads it", () => {
  const fonts = { heading: "Georgia", body: "Calibri", headingEa: "見出し書体", bodyEa: "本文書体" };
  it("gives the texts inside a chart the Japanese typeface of the template", async () => {
    const { drawingXml } = officeChartParts((await native(NOTES)).parts, fonts);
    const faces = [...drawingXml!.matchAll(/<a:ea typeface="([^"]*)"/g)].map((m) => m[1]);
    expect(faces.length).toBeGreaterThan(0);
    expect(new Set(faces)).toEqual(new Set(["本文書体"]));
  });
  it.each(Object.entries(ALL))("%s breaks none of its rules", async (_name, body) => {
    expect(chartViolations(officeChartParts((await native(body)).parts, fonts).chartXml)).toEqual([]);
  });
});

describe("the name of the category axis", () => {
  it("is written by the shapes, upright and sideways", () => {
    for (const set of ["", "horizontal: true\n"]) {
      const body = `${set}${NEAR.split("\n").filter((l) => !l.includes("計画")).join("\n")}`;
      for (const region of Object.values(REGIONS)) expect(written(spec(body), region).filter((t) => t.text === "四半期")).toHaveLength(1);
    }
  });
});

describe("#1126 never silent", () => {
  it.each([
    ["a name that is not in the chart", GROWTH.replace("growth: {}", "growth: {from: 1999}"), "1999"],
    ["a note on an unknown category", NOTES.replace("at: 4月", "at: 13月"), "13月"],
    ["a range with one series", RANGE.split("\n").slice(0, -1).join("\n"), "range"],
    ["a line outside a written axis", GROWTH.replace("120", "170").replace("labels: true", "labels: true\nymax: 160"), "目標"],
  ])("%s is reported", (_, body, word) => {
    expect(issues(body).join("\n")).toContain(word);
  });

  it("the six charts themselves are reported on nothing", () => {
    for (const [name, body] of Object.entries(ALL)) expect(issues(body), name).toEqual([]);
  });
});

describe("#1126 written back", () => {
  for (const [name, body] of Object.entries(ALL)) it(`${name}: the YAML of the spec reads back as the same spec`, () => {
    const s = spec(body);
    expect(parseDiagramYaml(diagramSpecToYaml(s))).toEqual(s);
    if (name !== "NEAR") expect(canSerializeToMermaid(s)).toBe(false);
  });
});

describe("#1126 in the form", () => {
  const full = yaml(`# 注釈
ylabel2: 右
growth: {from: 2022, to: 2024}
lines: [{value: 120, label: 目標}]
notes:
  - {at: 2023, text: 値上げ}
categories: [2022, 2023, 2024]
series:
  - {kind: bar, name: 売上, values: [82, 95, 110]}`);

  it("shows the right axis' name, the arrow's words, the lines and the notes", () => {
    const t = readChartTables(full)!;
    expect(t.fields.map((f) => [f.word, f.text])).toEqual([["ylabel2", "右"], ["growth", ""]]);
    expect(t.tables.map((x) => x.heading)).toEqual([undefined, "lines", "notes"]);
    expect(t.tables[2].rows[1].map((c) => c.text)).toEqual(["2023", "値上げ"]);
  });

  it("changes only what is typed, and what points at a renamed category follows", () => {
    const t = readChartTables(full)!;
    const line = setChartCell(full, t.tables[1].rows[1][1], "130");
    expect(line).toEqual({ source: full.replace("value: 120", "value: 130") });
    const renamed = setChartCell(full, t.tables[0].rows[2][0], "2023年") as { source: string };
    expect(parseDiagramYaml(renamed.source)!.xychart!.notes![0].at).toBe("2023年");
    const first = setChartCell(full, t.tables[0].rows[1][0], "2022年") as { source: string };
    expect(parseDiagramYaml(first.source)!.xychart!.growth).toEqual({ from: "2022年", to: "2024" });
  });

  it("adds and deletes lines and notes, the last one too; a deleted category takes its note along", () => {
    const more = insertChartRow(full, 1, 2) as { source: string };
    expect(parseDiagramYaml(more.source)!.xychart!.lines).toEqual([{ value: 120, label: "目標" }, { value: 0, label: "" }]);
    const none = deleteChartRow(full, 2, 1) as { source: string };
    expect(parseDiagramYaml(none.source)!.xychart!.notes).toBeUndefined();
    const less = deleteChartRow(full, 0, 2) as { source: string };
    expect(parseDiagramYaml(less.source)!.xychart).toMatchObject({ categories: ["2022", "2024"], growth: { from: "2022", to: "2024" } });
    expect(parseDiagramYaml(less.source)!.xychart!.notes).toBeUndefined();
  });
});
