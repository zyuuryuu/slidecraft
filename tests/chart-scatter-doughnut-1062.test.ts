/**
 * chart-scatter-doughnut-1062.test.ts — #1062: the doughnut form of a pie, and the scatter / bubble chart. Shapes,
 * native chart and diagnostics agree on the points, the colours and the text.
 */
import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { load as loadYaml } from "js-yaml";
import { midnightExecutive } from "../src/engine/theme";
import { parseDiagramJson, type DiagramSpec } from "../src/engine/schema";
import { computePieLayout, HOLE, ringSegs } from "../src/engine/diagram-pie";
import { computeScatterLayout } from "../src/engine/diagram-scatter";
import { scatterProblems, scatterRanges } from "../src/engine/scatter-data";
import { canSerializeToMermaid, diagramSpecToYaml } from "../src/engine/diagram-serialize";
import { chartSpecToNativeChart, deckHasCharts, nativeChartRect } from "../src/engine/pptx-native-chart";
import { parseMd } from "../src/engine/md-parser";
import { buildNativeChartParts } from "../src/engine/pptx-native-chart-parts";
import * as S from "../src/mcp/session";
import { templateBytes } from "./native-chart-fixtures";

const theme = midnightExecutive();
const spec = (o: Record<string, unknown>): DiagramSpec => parseDiagramJson(JSON.stringify({ direction: "TB", nodes: [], edges: [], ...o }));
const parts = (s: DiagramSpec) => { const r = nativeChartRect(s)!; return buildNativeChartParts(chartSpecToNativeChart(s, theme)!, r, r.scale); };
const RING = spec({ type: "pie", pie: { style: "doughnut", center: "144億円\n2025年度", highlight: ["海外"] }, nodes: [{ id: "a", label: "国内", value: 72 }, { id: "b", label: "海外", value: 72 }] });
const BUBBLE = spec({
  type: "scatter",
  scatter: { xlabel: "成長率", ylabel: "利益率", sizeLabel: "売上", series: [
    { name: "既存", points: [{ label: "国内", x: 2, y: 12, size: 64 }, { label: "保守", x: 4, y: 15, size: 16 }] },
    { name: "新規", points: [{ label: "海外", x: 14, y: -3, size: 16 }] },
  ] },
});
const issues = async (s: DiagramSpec) => {
  const session = S.createSession();
  await S.newProject(session, templateBytes(), `# 図\n\n\`\`\`diagram\n${diagramSpecToYaml(s)}\n\`\`\`\n`);
  return S.getDiagnostics(session).issues.filter((i) => i.id.startsWith("chart-"));
};

describe("#1062 doughnut", () => {
  it("a slice is a ring piece between the hole and the rim", () => {
    for (const g of ringSegs(0, 0, 2, 1, 270, 500)) {
      if (g.op === "Z") continue;
      const d = Math.hypot(g.x, g.y);
      expect(Math.min(Math.abs(d - 2), Math.abs(d - 1))).toBeLessThan(1e-9);
    }
  });

  it("the text in the hole fits it, first line large; a plain pie has none", () => {
    const { hole, r } = computePieLayout(RING, 0.8);
    expect(hole!.r).toBeCloseTo(r * HOLE, 9);
    expect(hole!.lines.map((l) => l.text)).toEqual(["144億円", "2025年度"]);
    expect(hole!.lines[0].pt).toBeGreaterThan(hole!.lines[1].pt);
    expect(computePieLayout({ ...RING, pie: undefined }, 0.8)).not.toHaveProperty("hole");
  });

  it("native: a doughnut chart with the same hole, faded slices and the text over its centre", async () => {
    const { chartXml, frameXml } = await parts(RING);
    expect(chartXml).toContain(`<c:holeSize val="${Math.round(HOLE * 100)}"/>`);
    expect(chartXml.match(/<c:dLblPos/)).toBeNull(); // not allowed on a doughnut
    expect(frameXml).toContain("144億円");
    const [, x, w] = chartXml.match(/<c:x val="([\d.]+)"[\s\S]*?<c:w val="([\d.]+)"/)!.map(Number);
    const f = nativeChartRect(RING)!;
    expect(f.x + (x + w / 2) * f.w).toBeCloseTo(computePieLayout(RING, 0.8).cx, 3);
  });
});

describe("#1062 scatter / bubble", () => {
  it("every point lies where its axes say, and bubble areas follow the sizes", () => {
    const lay = computeScatterLayout(BUBBLE, 0.8);
    const { x } = scatterRanges(BUBBLE.scatter!);
    const [big, small] = lay.marks;
    expect(big.x).toBeCloseTo(lay.x0 + ((2 - x.min) / (x.max - x.min)) * (lay.x1 - lay.x0), 6);
    expect(big.r / small.r).toBeCloseTo(2, 6); // 64 : 16 in area
    expect(lay.xlabel).toBe("成長率（円の大きさ：売上）");
  });

  it("names step aside for other points", () => {
    const s = spec({ type: "scatter", scatter: { series: [{ points: [{ label: "左の点", x: 5, y: 5 }, { label: "右の点", x: 5.3, y: 5 }, { x: 0, y: 0 }, { x: 10, y: 10 }] }] } });
    expect(computeScatterLayout(s, 0.8).marks[0].label!.side).not.toBe("r");
  });

  it("the axis starts at 0 only when the values are near it, and a written range is kept", () => {
    const at = (y: number[], set = {}) => scatterRanges(spec({ type: "scatter", scatter: { ...set, series: [{ points: y.map((v, i) => ({ x: i, y: v })) }] } }).scatter!).y;
    expect(at([1, 9]).min).toBe(0);
    expect(at([80, 95]).min).toBeGreaterThan(0);
    expect(at([-3, 9]).min).toBeLessThan(-3);
    expect(at([1, 9], { ymin: -5, ymax: 20 })).toMatchObject({ min: -5, max: 20 });
  });

  it("native: the same points, sides and ranges; no empty numbers in the chart or its workbook", async () => {
    const nc = chartSpecToNativeChart(BUBBLE, theme)!;
    expect(nc.type).toBe("bubble");
    expect(nc.data.map((d) => d.values)).toEqual([[2, 4, 14], [12, 15, null], [null, null, -3]]);
    const { x, y } = scatterRanges(BUBBLE.scatter!);
    expect(nc.options).toMatchObject({ catAxisMinVal: x.min, catAxisMaxVal: x.max, valAxisMinVal: y.min, valAxisMaxVal: y.max });
    const sides = computeScatterLayout(BUBBLE, 0.8).marks.map((m) => m.label!.side);
    expect([...Object.values(nc.series![0].labels!.pointPositions!), ...Object.values(nc.series![1].labels!.pointPositions!)]).toEqual(sides);
    const { chartXml, workbook } = await parts(BUBBLE);
    expect(chartXml).not.toMatch(/<c:v>\s*<\/c:v>/);
    expect(chartXml).toContain("<a:t>海外</a:t>");
    const sheet = await (await JSZip.loadAsync(workbook)).file("xl/worksheets/sheet1.xml")!.async("string");
    expect(sheet).not.toContain("<v></v>");
    expect(sheet).toContain("<v>-3</v>");
  });
});

describe("#1062 text form and review", () => {
  it("both survive YAML and are not offered as Mermaid", () => {
    for (const s of [RING, BUBBLE]) {
      const back = parseDiagramJson(JSON.stringify(loadYaml(diagramSpecToYaml(s))));
      expect([back.pie, back.scatter]).toEqual([s.pie, s.scatter]);
      expect(canSerializeToMermaid(s)).toBe(false);
    }
    expect(canSerializeToMermaid({ ...RING, pie: undefined })).toBe(true);
  });

  it("reports what does not take effect", async () => {
    expect(await issues(RING)).toEqual([]);
    expect(await issues(BUBBLE)).toEqual([]);
    expect((await issues({ ...RING, pie: { center: "x", highlight: ["無い"] } })).map((i) => i.id)).toEqual(["chart-setting", "chart-setting"]);
    expect((await issues({ ...BUBBLE, scatter: { ...BUBBLE.scatter!, xmax: 10 } }))[0].id).toBe("chart-value-outside-axis");
    const mixed = spec({ type: "scatter", scatter: { series: [{ points: [{ label: "a", x: 1, y: 1, size: 2 }, { label: "b", x: 2, y: 2 }] }] } });
    expect(scatterProblems(mixed.scatter!).join()).toContain("b");
  });
});

describe("#1062 the File menu's chart choice appears only for charts PowerPoint can hold", () => {
  it.each([
    ["```diagram\ntype: pie\nnodes:\n  - { id: a, label: A, value: 1 }\n```", true],
    ["```mermaid\npie\n  \"A\" : 1\n```", true],
    ["```diagram\ntype: kpi\nnodes: []\nkpi: { cards: [{ value: \"1\" }] }\n```", false],
    ["- 本文", false],
  ])("%s → %s", (body, expected) => {
    expect(deckHasCharts(parseMd(`# 図\n\n${body}\n`))).toBe(expected);
  });
});
