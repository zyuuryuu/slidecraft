/** The numbers of a chart's axis read like the numbers at its bars and in the text around it (review in PowerPoint,
 *  #1223): 50,000 instead of 50k or 50000, and −20 with the minus sign of the text instead of a hyphen. */
import { describe, expect, it } from "vitest";
import { computeScatterLayout } from "../src/engine/diagram-scatter";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { computeXychartLayout } from "../src/engine/diagram-xychart";
import { estTextWidth } from "../src/engine/draw-target";
import { buildNativeChartParts } from "../src/engine/pptx-native-chart-parts";
import { chartSpecToNativeChart, nativeChartRect } from "../src/engine/pptx-native-chart";
import type { DiagramSpec } from "../src/engine/schema";
import { midnightExecutive } from "../src/engine/theme";
import { labelFormat, labelText, rightRange } from "../src/engine/xychart-data";

const theme = midnightExecutive();
const xy = (body: string): DiagramSpec => parseDiagramYaml(`type: xychart\nnodes: []\nxychart:\n  categories: [春, 夏, 秋]\n${body}`)!;
const bars = (values: number[], more = ""): DiagramSpec => xy(`${more}  series:\n    - {kind: bar, name: 甲, values: [${values.join(", ")}]}`);
const ticks = (s: DiagramSpec) => computeXychartLayout(s, 0.8).yticks.map((t) => t.label);
/** The number formats of the value axes, in the order of the file. */
async function formats(s: DiagramSpec): Promise<string[]> {
  const { chartXml } = await buildNativeChartParts(chartSpecToNativeChart(s, theme)!, nativeChartRect(s)!);
  return [...chartXml.matchAll(/<c:valAx>[\s\S]*?<\/c:valAx>/g)].map((m) => {
    const [, code, linked] = m[0].match(/<c:numFmt formatCode="([^"]*)" sourceLinked="(\d)"/)!;
    expect(linked, "a linked axis would take the format of the data").toBe("0");
    return code.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  });
}

describe("the numbers of the value axis", () => {
  it("are in groups of three digits in both forms", async () => {
    expect(ticks(bars([31480, 42000, 18000]))).toEqual(["0", "10,000", "20,000", "30,000", "40,000", "50,000"]);
    expect(await formats(bars([31480, 42000, 18000]))).toEqual(['#,##0;"−"#,##0']);
  });

  it("below 0 have the minus sign of the text, in both forms", async () => {
    expect(ticks(bars([3000, -2000, 1000]))[0]).toMatch(/^−\d,000$/);
    expect(await formats(bars([3000, -2000, 1000]))).toEqual(['#,##0;"−"#,##0']);
    expect(ticks(bars([30, -20, 10]))[0]).toBe("−20");
    expect(await formats(bars([30, -20, 10]))).toEqual(['General;"−"General']);
  });

  it("on parts of 1 keep their decimals", async () => {
    expect(ticks(bars([0.2, -0.05, 0.1]))).toContain("0.05");
    expect(await formats(bars([0.2, -0.05, 0.1]))).toEqual(['General;"−"General']);
  });

  it("of a right axis with values below 0 are whole steps around 0", () => {
    const s = xy("  series:\n    - {kind: bar, name: 甲, values: [31480, 42000, 47250]}\n    - {kind: line, name: 乙, axis: right, values: [4.1, -6, 8]}");
    const lay = computeXychartLayout(s, 0.8);
    expect(lay.right!.ticks.map((t) => t.label)).toEqual(["−10", "−5", "0", "5", "10", "15"]);
    expect(rightRange(s.xychart!)).toEqual({ ymin: -10, ymax: 15, step: 5 });
  });

  it("have room in a narrow chart", () => {
    const lay = computeXychartLayout(bars([2500000, 9800000, 4000000]), 0.8, { w: 3, h: 2.5 });
    for (const t of lay.yticks) expect(estTextWidth(t.label, 9) / 72, t.label).toBeLessThan(lay.x0 - lay.bbox.minX);
  });

  it("each axis of a scatter chart has its own format", async () => {
    const s = parseDiagramYaml("type: scatter\nnodes: []\nscatter:\n  xlabel: 売上\n  ylabel: 伸び\n  series:\n    - name: 甲\n      points: [{x: 12000, y: -0.2}, {x: 48000, y: 0.4}]")!;
    const lay = computeScatterLayout(s, 0.8);
    expect(lay.xticks.map((t) => t.label)).toContain("20,000");
    expect(lay.yticks[0].label).toMatch(/^−0\.\d+$/);
    expect(await formats(s)).toEqual(['#,##0;"−"#,##0', 'General;"−"General']);
  });
});

it("a written value has the same minus sign in both forms", () => {
  expect([labelText(-1234, 0), labelText(-7, 0, true)]).toEqual(["−1,234", "−7"]);
  expect(labelFormat(0)).toBe('#,##0;"−"#,##0');
  const labels = (s: DiagramSpec) => Object.values(chartSpecToNativeChart(s, theme)!.series!).map((f) => f.labels?.format).filter(Boolean);
  expect(labels(bars([3, -2, 1], "  labels: true\n"))).toEqual(['#,##0;"−"#,##0']);
  expect(labels(xy("  style: stacked\n  labels: true\n  series:\n    - {kind: bar, name: 甲, values: [3, -2, 1]}\n    - {kind: bar, name: 乙, values: [3, -2, 1]}"))[0]).toBe('#,##0;"−"#,##0;;');
});

it("the number under a bar that hangs down keeps off the category names", () => {
  for (const low of [-18000, -19900, -4000]) {
    const lay = computeXychartLayout(bars([31480, low, 47250], "  labels: true\n"), 0.8, { w: 8, h: 4 });
    const under = lay.values.find((v) => v.text.startsWith("−"))!;
    expect(under.y + under.h, String(low)).toBeLessThanOrEqual(lay.yBot + 0.05); // the row of names begins 0.04 under the plot
  }
});
