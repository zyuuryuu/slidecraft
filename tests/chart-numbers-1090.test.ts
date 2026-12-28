/**
 * chart-numbers-1090.test.ts — #1090: a chart whose numbers were read wrong (1,200 → 1 and 200), whose items and
 * values do not match, or that has a setting nobody reads, drew a plausible wrong chart without a word.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import * as S from "../src/mcp/session";
import { computeXychartLayout } from "../src/engine/diagram-xychart";
import { chartSpecToNativeChart } from "../src/engine/pptx-native-chart";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { readDiagramTexts, setDiagramText } from "../src/engine/diagram-text-edit";
import { parseDiagramJsonText } from "../src/engine/diagram-yaml";
import { getDiagramGuide } from "../src/mcp/guides";
import { midnightExecutive } from "../src/engine/theme";

const TEMPLATE = readFileSync(resolve(__dirname, "../public/templates/slide/エグゼクティブ_Executive_TemplateOnly.pptx"));
const xy = (categories: string, values: string, extra = "", kind = "bar") =>
  `type: xychart\nnodes: []\nxychart:\n  categories: [${categories}]\n${extra}  series:\n    - {kind: ${kind}, name: 売上, values: [${values}]}\n`;
async function chartWarnings(yaml: string): Promise<{ id?: string; message: string }[]> {
  const s = S.createSession(null);
  await S.newProject(s, TEMPLATE, `# 売上\n\n\`\`\`diagram\n${yaml}\`\`\`\n`);
  return S.getDiagnostics(s).issues.filter((i) => i.id?.startsWith("chart-"));
}

describe("#1090 numbers and items that do not match", () => {
  it("reports 1,200 read as two numbers, once, and says how to write it", async () => {
    const w = await chartWarnings(xy("4月, 5月, 6月", "1,200, 1,350, 1,480"));
    expect(w.map((i) => i.id)).toEqual(["chart-data-mismatch"]);
    expect(w[0].message).toContain("項目 3 つ");
    expect(w[0].message).toContain("売上 6 つ");
    expect(w[0].message).toContain("`1,200` は `1200`");
  });

  it("reports an item name cut at its comma", async () => {
    const w = await chartWarnings(xy("1,000万円未満, 1,000万円以上", "10, 20"));
    expect(w.map((i) => i.id)).toEqual(["chart-data-mismatch"]);
    expect(w[0].message).toContain('"1,000万円未満"');
  });

  it("reports cut names and cut numbers even when the counts then agree by chance", async () => {
    expect((await chartWarnings(xy("1,000万円未満, 1,000万円以上", "1,200, 1,350"))).map((i) => i.id)).toEqual(["chart-data-mismatch"]);
    expect((await chartWarnings(xy("4月, 5月", "1,000"))).map((i) => i.id)).toEqual(["chart-data-mismatch"]);
  });

  it("reports items without a value, for a radar too", async () => {
    expect((await chartWarnings(xy("a, b, c, d", "10, 20"))).map((i) => i.id)).toEqual(["chart-data-mismatch"]);
    const radar = "type: radar\nnodes: []\nradar:\n  axes: [a, b, c]\n  series:\n    - {name: x, values: [1, 2]}\n";
    expect((await chartWarnings(radar)).map((i) => i.id)).toEqual(["chart-data-mismatch"]);
  });

  it("stays silent on a chart that fits, written tight or with quoted commas", async () => {
    expect(await chartWarnings(xy("a, b, c", "100,200,300"))).toEqual([]);
    expect(await chartWarnings(xy("2023,2024", "10,200"))).toEqual([]);
    expect(await chartWarnings(xy('"1,000万円未満", "1,000万円以上"', "1200, 1350"))).toEqual([]);
  });

  it("draws nothing beyond the last item", () => {
    for (const kind of ["bar", "line", "area"]) {
      const spec = parseDiagramYaml(xy("a, b, c", "1,200, 1,350, 1,480", "  labels: true\n", kind))!;
      const lay = computeXychartLayout(spec, 0.8);
      const xs = [...lay.bars.map((b) => b.x + b.w), ...lay.polylines.flatMap((p) => p.pts.map((q) => q.x)), ...lay.areas.flatMap((a) => a.upper.map((q) => q.x))];
      expect(xs).toHaveLength(3);
      expect(Math.max(...xs)).toBeLessThanOrEqual(lay.x1);
      const unnamed = computeXychartLayout(parseDiagramYaml(xy("", "5, 6, 7", "", kind))!, 0.8);
      for (const b of unnamed.bars) expect(b.x + b.w).toBeLessThanOrEqual(unnamed.x1);
      const native = chartSpecToNativeChart(spec, midnightExecutive())!;
      expect(native.data[0].values).toEqual([1, 200, 1]);
      expect(native.options.valAxisMinVal).toBe(0);
    }
  });
});

describe("#1090 settings nobody reads", () => {
  it("names the unknown setting and the ones there are", async () => {
    const w = await chartWarnings(xy("a, b", "1, 2", "  stacked: true\n"));
    expect(w.map((i) => i.id)).toEqual(["chart-setting"]);
    expect(w[0].message).toContain("xychart の stacked");
    expect(w[0].message).toContain("style: stacked");
  });

  it("finds them in a series, a point and at the top, in one warning", async () => {
    const w = await chartWarnings(`${xy("a, b", "1, 2")}labels: true\n`.replace("name: 売上", "name: 売上, color: red"));
    expect(w).toHaveLength(1);
    expect(w[0].message).toContain("labels");
    expect(w[0].message).toContain("color");
    const cut = await chartWarnings("type: scatter\nnodes: []\nscatter:\n  series:\n    - name: ''\n      points: [{label: a, x: 1,200, y: 3}, {label: b, x: 2, y: 4}]\n");
    expect(cut.map((i) => i.id)).toEqual(["chart-setting"]);
    expect(cut[0].message).toContain("`1,200` は `1200`");
  });

  it("does not report a figure that is not a chart", async () => {
    expect(await chartWarnings("type: flowchart\nnodes: [{id: a, label: A, memo: x}]\n")).toEqual([]);
  });
});

describe("#1090 a typed \\n is a line break", () => {
  const FLOW = "type: flowchart\nnodes:\n  - id: a\n    label: 営業担当\\nが申請\n  - {id: b, label: 'C:\\new\\name'}\nedges:\n  - {from: a, to: b, label: 送る\\n翌日}\n";
  it("in an unquoted label, but not inside a Windows path", () => {
    const spec = parseDiagramYaml(FLOW)!;
    expect(spec.nodes.map((n) => n.label)).toEqual(["営業担当\nが申請", "C:\\new\\name"]);
    expect(spec.edges[0].label).toBe("送る\n翌日");
    expect(parseDiagramJsonText('{"type":"flowchart","nodes":[{"id":"a","label":"x\\\\ny"}]}')).toMatchObject({ nodes: [{ label: "x\ny" }] });
  });
  it("and the form changes only the text it edits", () => {
    expect(readDiagramTexts(FLOW)!.nodes[0].label).toBe("営業担当\nが申請");
    expect(setDiagramText(FLOW, { list: "nodes", index: 0, key: "label" }, "営業担当\nが申請")).toBe(FLOW);
    expect(setDiagramText(FLOW, { list: "nodes", index: 0, key: "label" }, "経理")).toBe(FLOW.replace("営業担当\\nが申請", "経理"));
  });
});

it("#1090 the guide says how to write numbers and names with commas", () => {
  expect(getDiagramGuide("xychart")).toMatchObject({ guide: expect.stringContaining("1200, never 1,200") });
});
