/** The numbers of a chart's axis read like the numbers at its bars (review in PowerPoint,
 *  #1223): 50,000 instead of 50k in the preview and 50000 in the native chart. */
import { describe, expect, it } from "vitest";
import { computeScatterLayout } from "../src/engine/diagram-scatter";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { computeXychartLayout } from "../src/engine/diagram-xychart";
import { estTextWidth } from "../src/engine/draw-target";
import { buildNativeChartParts } from "../src/engine/pptx-native-chart-parts";
import { chartSpecToNativeChart, nativeChartRect } from "../src/engine/pptx-native-chart";
import type { DiagramSpec } from "../src/engine/schema";
import { midnightExecutive } from "../src/engine/theme";
import { along, cross, inked } from "../src/engine/xychart-labels";
import { rightRange } from "../src/engine/xychart-data";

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
    expect(await formats(bars([31480, 42000, 18000]))).toEqual(['#,##0']);
  });

  it("below 0 are written the same way in both forms", async () => {
    expect(ticks(bars([3000, -2000, 1000]))[0]).toMatch(/^-\d,000$/);
    expect(await formats(bars([3000, -2000, 1000]))).toEqual(['#,##0']);
    expect(ticks(bars([30, -20, 10]))[0]).toBe("-20");
    expect(await formats(bars([30, -20, 10]))).toEqual(['General']);
  });

  it("on parts of 1 keep their decimals", async () => {
    expect(ticks(bars([0.2, -0.05, 0.1]))).toContain("0.05");
    expect(await formats(bars([0.2, -0.05, 0.1]))).toEqual(['General']);
  });

  const TWO = (left: string, right: string, more = "") => xy(`  labels: true\n${more}  series:\n    - {kind: bar, name: 甲, values: [${left}]}\n    - {kind: line, name: 乙, axis: right, values: [${right}]}`);
  it("two axes have 0 at one height when a value is below 0", () => {
    for (const [left, right] of [["31480, 42000, 47250", "4.1, -6, 8"], ["31480, -4200, 47250", "1400, 2500, 8000"], ["30, -20, 10", "-5, 40, 3"], ["1, 2, 3", "-5, -6, -7"], ["-1, -2, -3", "5, 6, 7"]]) {
      const lay = computeXychartLayout(TWO(left, right), 0.8);
      const zero = (t: readonly { label: string; y: number }[]) => t.find((o) => o.label === "0")!.y;
      expect(zero(lay.right!.ticks), `${left} / ${right}`).toBeCloseTo(zero(lay.yticks), 6);
      expect(lay.right!.ticks).toHaveLength(lay.yticks.length);
      const { ymin, ymax } = rightRange(TWO(left, right).xychart!)!;
      for (const v of right.split(",").map(Number)) expect(v >= ymin && v <= ymax, `${v} in ${ymin}..${ymax}`).toBe(true);
    }
  });

  it("axes without a value below 0, or with an end the author gave, stay as they are", () => {
    expect(computeXychartLayout(TWO("31480, 42000, 47250", "4.1, 6, 8"), 0.8).yticks[0].label).toBe("0");
    expect(rightRange(TWO("30, -20, 10", "5, 40, 3", "  ymax2: 50\n").xychart!)).toMatchObject({ ymin: 0, ymax: 50 });
  });

  it("the native chart has the same two ranges", () => {
    const nc = chartSpecToNativeChart(TWO("31480, -4200, 47250", "1400, 2500, 8000"), theme)!;
    const { ymin, ymax } = rightRange(TWO("31480, -4200, 47250", "1400, 2500, 8000").xychart!)!;
    expect(nc.secondAxis).toMatchObject({ min: ymin, max: ymax });
    const { valAxisMinVal: min, valAxisMaxVal: max } = nc.options;
    expect(min! / max!).toBeCloseTo(ymin / ymax, 9);
  });

  it("have room in a narrow chart", () => {
    const lay = computeXychartLayout(bars([2500000, 9800000, 4000000]), 0.8, { w: 3, h: 2.5 });
    for (const t of lay.yticks) expect(estTextWidth(t.label, 9) / 72, t.label).toBeLessThan(lay.x0 - lay.bbox.minX);
  });

  it("each axis of a scatter chart has its own format", async () => {
    const s = parseDiagramYaml("type: scatter\nnodes: []\nscatter:\n  xlabel: 売上\n  ylabel: 伸び\n  series:\n    - name: 甲\n      points: [{x: 12000, y: -0.2}, {x: 48000, y: 0.4}]")!;
    const lay = computeScatterLayout(s, 0.8);
    expect(lay.xticks.map((t) => t.label)).toContain("20,000");
    expect(lay.yticks[0].label).toMatch(/^-0\.\d+$/);
    expect(await formats(s)).toEqual(['#,##0', 'General']);
    // y goes below 0, so the numbers of x stand under the plot, like the painter's, and not on the 0 line in it
    const { chartXml } = await buildNativeChartParts(chartSpecToNativeChart(s, theme)!, nativeChartRect(s)!);
    expect([...chartXml.matchAll(/<c:tickLblPos val="(\w+)"/g)].map((m) => m[1])).toEqual(["low", "nextTo"]);
  });
});

it("the number under a bar that hangs down keeps off the category names", () => {
  for (const low of [-18000, -19900, -4000]) {
    const lay = computeXychartLayout(bars([31480, low, 47250], "  labels: true\n"), 0.8, { w: 8, h: 4 });
    const under = lay.values.find((v) => v.text.startsWith("-"))!;
    expect(under.y + under.h, String(low)).toBeLessThanOrEqual(lay.yBot + 0.05); // the row of names begins 0.04 under the plot
  }
});

it("the number of a point stands off its own line where the line turns up steeply", () => {
  const lay = computeXychartLayout(xy("  labels: true\n  series:\n    - {kind: line, name: 甲, values: [1000, 1200, 9000]}"), 0.8, { w: 5, h: 4 });
  const [a, b, c] = lay.polylines[0].pts;
  const text = inked(lay.values.find((v) => v.text === "1,200")!);
  for (const q of [...along(a, b), ...along(b, c)]) expect(cross(text, q)).toBe(false);
});

it("the number of the lowest point keeps off the category names", () => {
  for (const right of ["4.1, -6, 8", "4, -5, -5", "-1, -20, -9"]) {
    const lay = computeXychartLayout(xy(`  labels: true\n  series:\n    - {kind: bar, name: 甲, values: [31480, 42000, 47250]}\n    - {kind: line, name: 乙, axis: right, values: [${right}]}`), 0.8, { w: 8, h: 4 });
    for (const v of lay.values.filter((o) => o.text.startsWith("-"))) expect(inked(v).y + inked(v).h, `${v.text} of ${right}`).toBeLessThanOrEqual(lay.yBot + 0.06);
  }
});
