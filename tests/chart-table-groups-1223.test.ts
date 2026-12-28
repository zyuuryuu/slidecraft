/**
 * chart-table-groups-1223.test.ts — #1223: figures and words in line with the bars, brackets over bars, and a colour per
 * name: the same places and colours in the shapes, the native chart and the form.
 */
import { describe, it, expect } from "vitest";
import { midnightExecutive, type ThemeConfig } from "../src/engine/theme";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { diagramSpecToYaml } from "../src/engine/diagram-serialize";
import { computeXychartLayout, type XychartLayout } from "../src/engine/diagram-xychart";
import { computePieLayout } from "../src/engine/diagram-pie";
import { computeScatterLayout } from "../src/engine/diagram-scatter";
import { colorProblems, colorsByName, readColor } from "../src/engine/chart-own-colors";
import { extraProblems } from "../src/engine/xychart-extras";
import { lostTexts } from "../src/engine/figure-lost-text";
import { chartSpecToNativeChart, nativeChartRect } from "../src/engine/pptx-native-chart";
import { buildNativeChartParts } from "../src/engine/pptx-native-chart-parts";
import { deleteChartRow, deleteChartSeries, insertChartRow, insertChartSeries, readChartTables, setChartCell } from "../src/engine/chart-table-edit";
import { officeChartParts } from "../src/engine/pptx-native-office";
import { wrapWords } from "../src/engine/chart-names";
import { figureColors } from "../src/engine/figure-colors";
import { breaksBadly } from "../src/engine/phrase-break";
import type { Laid } from "../src/engine/layout-block-flex";
import { layoutBlock } from "../src/engine/layout-block-tighten";
import { parseLayoutBlock } from "../src/engine/layout-block-parse";
import { contrastRatio } from "../src/engine/layout-block-paint";
import { endColor } from "../src/engine/xychart-marks-paint";
import { estTextWidth, fitTransform } from "../src/engine/draw-target";
import { chartViolations } from "./helpers/office-rules";

const ACCENTS = { accent1: "#0B6FB8", accent2: "#2E7D5B", accent3: "#D9531E" };
const base = midnightExecutive();
const theme: ThemeConfig = { ...base, figure: { box: { fill: "#0B6FB8", ink: "#FFFFFF", accent: "#FFFFFF" }, surface: { fill: "#EEEEEE", ink: "#111111", sub: "#111111", accent: "#0B6FB8", up: "#10B981", down: "#EF4444" }, line: "#888888", lane: { bands: ["#FFFFFF", "#EEEEEE"], border: "#CCCCCC" }, series: ["#0B6FB8", "#5B6778", "#2E7D5B", "#D9531E"], accents: ACCENTS } };
const source = (body: string) => `type: xychart\nnodes: []\nxychart:\n${body.trim().split("\n").map((l) => `  ${l}`).join("\n")}\n`;
const spec = (body: string) => parseDiagramYaml(source(body))!;
const FIT = { w: 11, h: 5 };
const lay = (body: string, fit = FIT): XychartLayout => computeXychartLayout(spec(body), 0.8, fit, theme.figure!.series, undefined, ACCENTS);
const native = async (body: string) => {
  const s = spec(body);
  const region = { x: 1, y: 1.5, ...FIT };
  const rect = nativeChartRect(s, region)!;
  return buildNativeChartParts(chartSpecToNativeChart(s, theme, region)!, rect, rect.scale);
};

const RANK = `labels: true
horizontal: true
highlight: [冷凍]
categories: [冷凍, 冷蔵, 常温, 法人向け]
table:
  - {name: 伸び, values: [+31%, +4%, +1%, +9%]}
  - {name: 読み取り, values: [週末のまとめ買いが増えた, 値上げの分だけ伸びた, 値下げしても数量が動かない, 大口の契約が増えた]}
series:
  - {kind: bar, name: 売上, values: [62, 41, 23, 12]}`;
const STEPS = `labels: true
style: waterfall
totals: [前期, 今期]
categories: [前期, 値上げ, 新規店, 人件費, 今期]
groups: [{from: 値上げ, to: 新規店, label: 売上で +7}, {from: 人件費, to: 人件費, label: 費用で -2}]
table: [{name: 中身, values: ["", 4 月に平均 6% の値上げ, 春に 12 店を開いた, 採用を増やした, ""]}]
series:
  - {kind: bar, name: 利益, values: [14, 5, 2, -2, 19]}`;
const REGIONS = `categories: [Q1, Q2]
highlight: [関西]
colors: [{name: 関西, color: accent2}]
series:
  - {kind: line, name: 関東, values: [1, 2]}
  - {kind: line, name: 関西, values: [2, 3]}`;

const mid = (b: { y: number; h: number }) => b.y + b.h / 2;

describe("table: figures and words in line with the bars", () => {
  it("sideways bars: every cell is level with its bar, right of all bars and their values", () => {
    const l = lay(RANK);
    const cells = l.marks!.table!.cells.filter((c) => !c.head);
    expect(cells).toHaveLength(8);
    cells.forEach((c, i) => expect(mid(c.box)).toBeCloseTo(mid(l.bars[i % 4]), 6));
    const left = Math.min(...cells.map((c) => c.box.x));
    for (const v of l.values) expect(v.x + estTextWidth(v.text, v.pt) / 72).toBeLessThan(left);
    expect(Math.max(...cells.map((c) => c.box.x + c.box.w))).toBeLessThanOrEqual(l.bbox.maxX + 1e-6);
  });

  it("upright bars: every cell is under its bar, as wide as its slot, and the legend stands below the rows", () => {
    const l = lay(STEPS.replace("style: waterfall\ntotals: [前期, 今期]\n", "").replace("values: [14, 5, 2, -2, 19]}", "values: [14, 5, 2, 2, 19]}\n  - {kind: bar, name: 予算, values: [1, 2, 3, 4, 5]}"));
    const cells = l.marks!.table!.cells.filter((c) => !c.head);
    const centres = l.xlabels.map((x) => x.x);
    for (const c of cells) expect(centres.some((x) => Math.abs(c.box.x + c.box.w / 2 - x) < 1e-6)).toBe(true);
    for (const c of cells) expect(Math.max(...c.lines.map((t) => estTextWidth(t, 9) / 72))).toBeLessThanOrEqual(c.box.w + 0.03);
    const bottom = Math.max(...cells.map((c) => c.box.y + c.box.h));
    expect(l.legend).toHaveLength(2);
    expect(Math.min(...l.legend.map((g) => g.y))).toBeGreaterThanOrEqual(bottom);
    expect(l.bbox.maxY).toBeGreaterThan(bottom);
  });

  it("a highlighted category has a band through its bar and its cells", () => {
    const l = lay(RANK);
    const t = l.marks!.table!;
    expect(t.bands).toHaveLength(1);
    const [band, bar] = [t.bands[0].box, l.bars[0]];
    expect(band.y).toBeLessThan(bar.y);
    expect(band.y + band.h).toBeGreaterThan(bar.y + bar.h);
    expect(t.cells.filter((c) => c.strong).map((c) => c.lines.join(""))).toEqual(["+31%", "週末のまとめ買いが増えた"]);
    expect(lay(RANK.replace("highlight: [冷凍]\n", "")).marks!.table!.bands).toHaveLength(0);
  });

  it("the numbers of the value axis are left out where the values are written, in both forms", async () => {
    expect(lay(RANK).yticks).toHaveLength(0);
    expect((await native(RANK)).chartXml).toMatch(/<c:valAx>[\s\S]*?<c:delete val="1"\/>/);
    const plain = RANK.replace("labels: true\n", "");
    expect(lay(plain).yticks.length).toBeGreaterThan(2);
    expect((await native(plain)).chartXml).not.toMatch(/<c:valAx>[\s\S]*?<c:delete val="1"\/>/);
  });

  it("the native chart carries the same words and the band as shapes inside the chart", async () => {
    const { chartXml, drawingXml } = officeChartParts(await native(RANK), { heading: "Calibri", body: "Calibri", headingEa: "見出し書体", bodyEa: "本文書体" });
    for (const t of ["伸び", "+31%", "読み取り"]) expect(drawingXml).toContain(`<a:t>${t}</a:t>`);
    expect(drawingXml).toContain('<a:alpha val="13000"/>');
    expect(chartViolations(chartXml)).toEqual([]);
  });

  it("a long table does not push the bars out of a narrow chart", () => {
    const l = lay(RANK, { w: 5, h: 4 });
    expect(l.x1 - l.x0).toBeGreaterThan(0.6);
    const cells = l.marks!.table!.cells.filter((c) => !c.head);
    const rows = [0, 1, 2, 3].map((ci) => cells.filter((c) => Math.abs(mid(c.box) - mid(l.bars[ci])) < 1e-6));
    for (let i = 1; i < 4; i++) expect(Math.min(...rows[i].map((c) => c.box.y))).toBeGreaterThanOrEqual(Math.max(...rows[i - 1].map((c) => c.box.y + c.box.h)) - 1e-6);
  });

  it("words are broken between phrases", () => {
    expect(wrapWords("常温の品目を減らす", estTextWidth("常温の品目を減", 9) / 72 + 0.02, 9)).toEqual(["常温の品目を", "減らす"]);
  });

  it("a wrong number of cells is said", () => {
    expect(extraProblems(spec(RANK).xychart!).filter((p) => p.startsWith("table"))).toEqual([]);
    expect(extraProblems(spec(RANK.replace("+31%, ", "")).xychart!).join()).toContain("伸び 3 つ");
  });
});

describe("groups: a bracket over several bars", () => {
  it("stands over the bars it names and their values, one level in one line", () => {
    const l = lay(STEPS);
    const [a, b] = [...l.marks!.groups].sort((p, q) => p.pts[0].x - q.pts[0].x);
    expect(a.pts[0].x).toBeLessThan(l.bars[1].x);
    expect(a.pts[3].x).toBeGreaterThan(l.bars[2].x + l.bars[2].w);
    expect(a.pts[3].x).toBeLessThan(l.bars[3].x);
    expect(a.pts[0].y).toBeCloseTo(b.pts[0].y, 6);
    for (const v of l.values.slice(1, 4)) expect(a.pts[0].y).toBeLessThan(v.y + v.h / 2);
    expect(a.box.y).toBeGreaterThanOrEqual(l.bbox.minY);
  });

  it("a bracket over others stands above them", () => {
    const l = lay(STEPS.replace("groups: [", "groups: [{from: 今期, to: 前期, label: 全体}, "));
    const all = l.marks!.groups.find((g) => g.lines[0] === "全体")!;
    for (const g of l.marks!.groups) if (g !== all) expect(all.pts[0].y).toBeLessThanOrEqual(g.box.y);
    expect(all.box.y).toBeGreaterThanOrEqual(l.bbox.minY);
  });

  it("sideways bars have it left of their names", () => {
    const l = lay(`${RANK.replace("table:", "groups: [{from: 冷凍, to: 冷蔵, label: 低温}]\ntable:")}`);
    const g = l.marks!.groups[0];
    expect(Math.max(...g.pts.map((p) => p.x))).toBeLessThanOrEqual(l.x0 - l.horizontal!.labelW);
    expect(g.box.x).toBeGreaterThanOrEqual(l.bbox.minX - 1e-6);
    expect(g.pts[0].y).toBeLessThan(l.bars[0].y);
    expect(g.pts[3].y).toBeGreaterThan(l.bars[1].y + l.bars[1].h);
  });

  it("a name that is not in the chart is said", async () => {
    expect(extraProblems(spec(STEPS).xychart!)).toEqual([]);
    expect(extraProblems(spec(STEPS.replace("from: 値上げ", "from: 値下げ")).xychart!).join()).toContain("値下げ");
    expect((await native(STEPS)).drawingXml).toContain("<a:t>売上で +7</a:t>");
  });
});

describe("colors: one colour per name", () => {
  it("accent names, var() and hex are read; anything else is said", () => {
    expect(["accent2", "var(--accent2)", "#ff8800", "red"].map((c) => readColor(c, ACCENTS))).toEqual(["#2E7D5B", "#2E7D5B", "#FF8800", undefined]);
    expect(colorProblems([{ name: "関西", color: "red" }, { name: "九州", color: "accent1" }], ["関西"])).toHaveLength(2);
  });

  it("the same name keeps its colour whatever else the chart has; the others stay apart from it", () => {
    expect(colorsByName(theme.figure!.series!, ["関東", "関西"], [false, true], [{ name: "関西", color: "accent2" }], ACCENTS)).toEqual(["#0B6FB8", "#2E7D5B"]);
    expect(colorsByName(theme.figure!.series!, ["関西", "a", "b", "c"], [true, true, true, true], [{ name: "関西", color: "accent2" }], ACCENTS)).toEqual(["#2E7D5B", "#0B6FB8", "#5B6778", "#D9531E"]);
  });

  it("a template that repeats an accent still gives each accent name a colour of its own", () => {
    const { accents, series } = figureColors({ lt1: "FFFFFF", dk1: "1A2330", accent1: "0B6FB0", accent2: "2F7D5B", accent3: "0B6FB0", accent4: "5E6E7D", accent5: "FFFFFF", accent6: "1A2330" })!;
    expect([accents!.accent1, accents!.accent2, accents!.accent4]).toEqual(["#0B6FB0", "#2F7D5B", "#5E6E7D"]);
    expect(new Set(Object.values(accents!)).size).toBe(6);
    expect(series).not.toContain(accents!.accent3); // a shade of accent1, not a colour from outside the template
  });

  it("lines, slices and points: the shapes and the native chart agree", async () => {
    expect(lay(REGIONS).polylines[1].color).toBe("#2E7D5B");
    expect((await native(REGIONS)).chartXml).toContain('<a:srgbClr val="2E7D5B"');
    const pie = parseDiagramYaml("type: pie\npie: {colors: [{name: b, color: accent3}]}\nnodes:\n  - {id: a, label: a, value: 60}\n  - {id: b, label: b, value: 40}\n")!;
    expect(computePieLayout(pie, 0.8, undefined, theme.figure!.series, ACCENTS).slices[1].color).toBe("#D9531E");
    expect(chartSpecToNativeChart(pie, theme)!.options.chartColors![1]).toBe("D9531E");
    const dots = parseDiagramYaml("type: scatter\nnodes: []\nscatter:\n  colors: [{name: b, color: accent3}]\n  series:\n    - {name: a, points: [{x: 1, y: 1}]}\n    - {name: b, points: [{x: 2, y: 2}]}\n")!;
    expect(computeScatterLayout(dots, 0.8, undefined, theme.figure!.series, ACCENTS).marks[1].color).toBe("#D9531E");
  });

  it("a category's colour is its bar's, its band's and its cells'", async () => {
    const body = RANK.replace("highlight:", "colors: [{name: 冷凍, color: accent3}]\nhighlight:");
    const l = lay(body);
    expect(l.bars[0].color).toBe("#D9531E");
    expect(l.marks!.table!.bands[0].color).toBe("#D9531E");
    expect((await native(body)).chartXml).toMatch(/<c:dPt><c:idx val="0"\/>[\s\S]*?D9531E/);
    expect(lay(STEPS.replace("groups:", "colors: [{name: 前期, color: accent3}]\ngroups:")).bars[0].color).toBe("#D9531E");
  });
});

describe("texts around and on a chart (review in PowerPoint)", () => {
  const textOf = (l: Laid): Laid => (l.node.t === "text" ? l : textOf(l.kids[0]));
  it("a caption of a few lines in a layout block does not break inside a word", () => {
    const text = "6か月後も続けている人の割合。前の年より7ポイント高い";
    for (const w of [2.6, 3, 3.9, 4.4]) {
      const { root } = parseLayoutBlock(`<div style="display:flex; flex-direction:column"><p>${text}</p></div>`);
      const laid = layoutBlock(root!, { x: 0, y: 0, w, h: 4 }, { basePt: 18, issues: [] });
      const p = textOf(laid);
      expect(breaksBadly(text, p.lines!), `${w}: ${p.lines!.join(" / ")}`).toBe(false);
    }
  });

  it("the numbers on a small pie are drawn at 11pt at least, in both forms", () => {
    const pie = parseDiagramYaml("type: pie\npie: {style: doughnut}\nnodes:\n  - {id: a, label: 関東, value: 45}\n  - {id: b, label: 関西, value: 38}\n  - {id: c, label: 中部, value: 17}\n")!;
    for (const region of [{ x: 0, y: 0, w: 3, h: 1.6 }, { x: 0, y: 0, w: 3.2, h: 2.2 }, { x: 0, y: 0, w: 6, h: 4 }]) {
      const l = computePieLayout(pie, 0.8, region);
      expect(l.valuePt * fitTransform(l.bbox, region).scale).toBeGreaterThanOrEqual(11 - 1e-6);
      expect(chartSpecToNativeChart(pie, theme, region)!.options.dataLabelFontSize).toBe(l.valuePt);
    }
  });

  it("a line out of the highlight keeps a name that can be read", () => {
    for (const page of ["#FFFFFF", "#0E0E12"]) {
      const t = { ...theme, diagram_style: { ...theme.diagram_style, slide_bg: page } };
      expect(contrastRatio(endColor("#0B6FB8", true, t), page)).toBeGreaterThanOrEqual(7);
    }
  });
});

describe("source, form and warnings", () => {
  it.each([["RANK", RANK], ["STEPS", STEPS], ["REGIONS", REGIONS]])("%s: written back as it was read, and all of its text is drawn", (_n, body) => {
    const s = spec(body);
    expect(parseDiagramYaml(diagramSpecToYaml(s))).toEqual(s);
    expect(lostTexts(s)).toEqual([]);
  });

  it("numbers in a table are the characters typed", () => {
    expect(spec(RANK.replace("[+31%, +4%, +1%, +9%]", "[1.50, 2, +3, 4]")).xychart!.table![0].values).toEqual(["1.50", "2", "+3", "4"]);
    expect(spec("categories: [2023, 2024]\ngroups: [{from: 2023, to: 2024, label: a}]\nseries:\n  - {kind: bar, values: [1, 2]}").xychart!.groups![0].from).toBe("2023");
  });

  const src = source(`${RANK.replace("table:", "groups: [{from: 冷凍, to: 冷蔵, label: 低温}]\ncolors: [{name: 冷凍, color: accent2}]\ntable:")}`);
  const tables = (s: string) => readChartTables(s)!.tables;
  const done = (e: ReturnType<typeof setChartCell>) => { if ("refused" in e) throw new Error(e.refused); return e.source; };

  it("the form shows them as tables; one cell changes only its characters", () => {
    expect(tables(src).map((t) => t.heading)).toEqual([undefined, "table", "groups", "colors"]);
    expect(done(setChartCell(src, tables(src)[1].rows[1][1], "+35%"))).toBe(src.replace("+31%", "+35%"));
    expect(done(setChartCell(src, tables(src)[2].rows[1][2], "冷やす品"))).toBe(src.replace("label: 低温", "label: 冷やす品"));
    expect(done(setChartCell(src, tables(src)[3].rows[1][1], "accent3"))).toBe(src.replace("accent2", "accent3"));
  });

  it("a renamed item is followed; a deleted one takes its cells, bracket and colour along", () => {
    const renamed = parseDiagramYaml(done(setChartCell(src, tables(src)[0].rows[1][0], "冷凍食品")))!.xychart!;
    expect([renamed.groups![0].from, renamed.colors![0].name, renamed.highlight![0]]).toEqual(["冷凍食品", "冷凍食品", "冷凍食品"]);
    const cut = parseDiagramYaml(done(deleteChartRow(src, 0, 1)))!.xychart!;
    expect(cut.table![0].values).toEqual(["+4%", "+1%", "+9%"]);
    expect([cut.groups, cut.colors, cut.highlight]).toEqual([undefined, undefined, undefined]);
    expect(parseDiagramYaml(done(insertChartRow(src, 0, 2)))!.xychart!.table![0].values).toEqual(["+31%", "", "+4%", "+1%", "+9%"]);
  });

  it("columns are added and deleted; the last one takes the table along", () => {
    const more = done(insertChartSeries(src, 3, 1));
    expect(parseDiagramYaml(more)!.xychart!.table!.map((t) => t.values.length)).toEqual([4, 4, 4]);
    expect(parseDiagramYaml(more)!.xychart!.series).toHaveLength(1);
    const none = done(deleteChartSeries(done(deleteChartSeries(src, 1, 1)), 1, 1));
    expect(parseDiagramYaml(none)!.xychart!.table).toBeUndefined();
  });
});
