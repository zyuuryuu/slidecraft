/**
 * chart-fixes-1057-1059.test.ts — three silent failures found while comparing with python-pptx:
 * #1057 negative bars vanished or pointed up, #1058 an unquoted year on the axis stopped the export,
 * #1059 a number cut across lines in a narrow ```layout box raised nothing.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import * as S from "../src/mcp/session";
import { computeXychartLayout, xychartRange } from "../src/engine/diagram-xychart";
import { chartSpecToNativeChart } from "../src/engine/pptx-native-chart";
import { parseDiagramYaml, parseDiagramYamlResult } from "../src/engine/diagram-node-shrink";
import type { DiagramSpec } from "../src/engine/schema";
import { figureSourceToYaml } from "../src/engine/apply-slide-edit";
import { validateDiagramSource } from "../src/engine/mermaid-to-diagram";
import { readDiagramTexts } from "../src/engine/diagram-text-edit";
import { planLayoutBlock } from "../src/engine/layout-block-paint";
import { midnightExecutive } from "../src/engine/theme";

const TEMPLATE = readFileSync(resolve(__dirname, "../public/templates/slide/エグゼクティブ_Executive_TemplateOnly.pptx"));
const xy = (values: number[], extra = "", kind = "bar") =>
  `type: xychart\ntitle: ""\nnodes: []\nxychart:\n  categories: [a, b, c]\n${extra}  series:\n    - {kind: ${kind}, name: x, values: [${values.join(", ")}]}\n`;
const spec = (y: string): DiagramSpec => {
  const s = parseDiagramYaml(y);
  if (!s) throw new Error("not a diagram");
  return s;
};
const session = async (figure: string) => {
  const s = S.createSession(null);
  await S.newProject(s, TEMPLATE, `# 売上\n\n${figure}\n`);
  return s;
};
const diagram = (y: string) => `\`\`\`diagram\n${y}\`\`\``;
const ids = (s: S.Session) => S.getDiagnostics(s).issues.map((i) => i.id);

/** Pixel of a value, read off the two outer ticks. */
function pixel(y: string) {
  const s = spec(y);
  const lay = computeXychartLayout(s, 0.8);
  const { ymin, ymax } = xychartRange(s.xychart);
  return { lay, at: (v: number) => lay.yBot - ((v - ymin) / (ymax - ymin)) * (lay.yBot - lay.yTop) };
}

describe("#1057 negative values", () => {
  it("draws a negative bar from the 0 line down to its value", () => {
    const { lay, at } = pixel(xy([50, -30, 20]));
    const [a, b] = lay.bars;
    expect(a.y).toBeCloseTo(at(50));
    expect(a.y + a.h).toBeCloseTo(at(0));
    expect(b.y).toBeCloseTo(at(0));
    expect(b.y + b.h).toBeCloseTo(at(-30));
    expect(at(-30)).toBeLessThanOrEqual(lay.yBot);
    expect(lay.yBase).toBeCloseTo(at(0));
    expect(lay.yticks.map((t) => t.label)).toEqual(["-40", "-20", "0", "20", "40", "60"]);
  });

  it("stands the bars on 0 with an explicit ymin below 0 too", () => {
    const { lay, at } = pixel(xy([50, -30, 20], "  ymin: -40\n"));
    expect(lay.bars[1].y).toBeCloseTo(at(0));
    expect(lay.bars[1].y + lay.bars[1].h).toBeCloseTo(at(-30));
  });

  it.each([
    [[-30, -10, -20], -30, 0],
    [[0.2, -0.05, 0.1], -0.05, 0.2],
    [[1200, -300, 0], -500, 1500],
  ])("range of %j is whole steps through 0", (values, ymin, ymax) => {
    const r = xychartRange(spec(xy(values)).xychart);
    expect([r.ymin, r.ymax]).toEqual([ymin, ymax]);
  });

  it("names every step of a small scale apart", () => {
    expect(computeXychartLayout(spec(xy([0.2, -0.05, 0.1])), 0.8).yticks.map((t) => t.label)).toEqual(["-0.05", "0", "0.05", "0.1", "0.15", "0.2"]);
  });

  it("keeps the points of a line at their values", () => {
    const { lay, at } = pixel(xy([50, -30, 20], "", "line"));
    expect(lay.polylines[0].pts[1].y).toBeCloseTo(at(-30));
  });

  it("gives the native chart the same axis", () => {
    const s = spec(xy([50, -30, 20]));
    const r = xychartRange(s.xychart);
    expect(chartSpecToNativeChart(s, midnightExecutive())!.options).toMatchObject({ valAxisMinVal: r.ymin, valAxisMaxVal: r.ymax, valAxisMajorUnit: r.step });
    expect(r.ymin).toBeLessThanOrEqual(-30);
  });

  it("leaves a chart without negative values as it was", () => {
    const s = spec(xy([50, 30, 20]));
    expect(xychartRange(s.xychart)).toEqual({ ymin: 0, ymax: 50 });
    const lay = computeXychartLayout(s, 0.8);
    expect(lay.yBase).toBe(lay.yBot);
    const o = chartSpecToNativeChart(s, midnightExecutive())!.options;
    expect(o.valAxisMinVal).toBe(0);
    expect(o).not.toHaveProperty("valAxisMaxVal");
    expect(o).not.toHaveProperty("valAxisMajorUnit");
  });

  it("reports values outside a written axis, and only those", async () => {
    const cut = await session(diagram(xy([50, -30, 20], "  ymin: -10\n  ymax: 40\n")));
    const found = S.getDiagnostics(cut).issues.filter((i) => i.id === "chart-value-outside-axis");
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain("2 件");
    expect(found[0].message).toContain("x・b = -30");
    expect(ids(await session(diagram(xy([50, -30, 20]))))).not.toContain("chart-value-outside-axis");
  });
});

describe("#1058 numbers typed as names", () => {
  const YEARS = `type: xychart\ntitle: ""\nnodes: []\nxychart:\n  categories: [2023, 2024, 2025, 2026]\n  series:\n    - {kind: bar, name: 売上, values: [90, 104, 118, 144]}\n`;

  it("reads years as names, raises nothing and exports", async () => {
    expect(spec(YEARS).xychart!.categories).toEqual(["2023", "2024", "2025", "2026"]);
    const s = await session(diagram(YEARS));
    expect(ids(s)).not.toContain("diagram-invalid");
    for (const charts of ["shapes", "native"] as const) {
      expect((await S.exportPptxBytes(s, "reject", charts)).bytes.length).toBeGreaterThan(0);
    }
  });

  it("keeps the characters typed", () => {
    const y = YEARS.replace("[2023, 2024, 2025, 2026]", "[2.0, 2.10, 007, 1e3]");
    expect(spec(y).xychart!.categories).toEqual(["2.0", "2.10", "007", "1e3"]);
  });

  it("covers the other displayed names", () => {
    expect(spec("type: radar\nnodes: []\nradar:\n  axes: [2023, 2024, 2025]\n  series: [{name: 1, values: [1, 2, 3]}]\n").radar).toMatchObject({ axes: ["2023", "2024", "2025"], series: [{ name: "1" }] });
    expect(spec("type: pie\ntitle: 2024\nnodes: [{id: a, label: 2023, value: 3}]\n")).toMatchObject({ title: "2024", nodes: [{ label: "2023", value: 3 }] });
    expect(spec("type: kpi\nnodes: []\nkpi:\n  cards: [{value: 144, label: 2023, delta: +3}]\n").kpi!.cards[0]).toMatchObject({ value: "144", label: "2023", delta: "+3" });
  });

  it("reads JSON the same way, on every door", () => {
    const json = JSON.stringify({ type: "xychart", title: "", nodes: [], xychart: { categories: [2023], series: [{ kind: "bar", values: [1] }] } });
    expect(validateDiagramSource(json, "json")).toBeNull();
    const r = figureSourceToYaml(json, "json");
    expect("yaml" in r && spec(r.yaml).xychart!.categories).toEqual(["2023"]);
    expect(validateDiagramSource(YEARS, "yaml")).toBeNull();
    expect(readDiagramTexts("type: pie\nnodes: [{id: a, label: 2.10, value: 3}]\n")!.nodes[0].label).toBe("2.10");
  });

  it("still rejects a number where a word with a fixed meaning belongs, and a word where a number belongs", () => {
    expect(parseDiagramYamlResult(YEARS.replace("kind: bar", "kind: 1")).ok).toBe(false);
    expect(parseDiagramYamlResult(YEARS.replace("[90,", "[多い,")).ok).toBe(false);
  });
});

describe("#1059 a number or word cut across lines", () => {
  const cuts = (html: string, px: number) =>
    planLayoutBlock(html, { x: 0, y: 0, w: px / 96, h: 5 }, { basePt: 18 }).issues.filter((i) => i.code === "word-break");

  it("reports it once in a 60px box, and not in a wide one", () => {
    const found = cuts("<h1>144 億</h1>", 60);
    expect(found).toHaveLength(1);
    expect(found[0].message).toContain("14／4");
    expect(cuts("<h1>144 億</h1>", 400)).toEqual([]);
  });

  it("does not report ordinary wrapping", () => {
    expect(cuts("<p>原稿を書けば、会社のテンプレートに沿ったスライドが数分で出ます。</p>", 120)).toEqual([]);
    expect(cuts("<p>売上は 144 億円、前年比 1.2% の増加です</p>", 120)).toEqual([]);
    expect(cuts("<p>a state-of-the-art tool</p>", 90)).toEqual([]);
  });

  it("reaches get_deck_issues as layout-block-fit", async () => {
    const s = await session('```layout\n<div style="width:60px"><h1>144 億</h1></div>\n```');
    expect(S.getDiagnostics(s).issues.filter((i) => i.id === "layout-block-fit" && i.message.includes("途中で改行"))).toHaveLength(1);
  });
});
