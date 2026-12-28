/**
 * chart-names-two-lines.test.ts — #1097: one long category name must not make every text of the chart small. It goes on
 * two lines; the chart keeps the size of its text.
 */
import { describe, it, expect } from "vitest";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";
import { legendPlaces, legendRows, nameSlot, twoLines } from "../src/engine/chart-names";
import { computeXychartLayout } from "../src/engine/diagram-xychart";
import { paintDiagram } from "../src/engine/diagram-painter";
import { buildNativeChartParts } from "../src/engine/pptx-native-chart-parts";
import { chartSpecToNativeChart } from "../src/engine/pptx-native-chart";
import { midnightExecutive } from "../src/engine/theme";
import { estTextWidth, type Box, type DrawTarget } from "../src/engine/draw-target";

const chart = (categories: string[], extra = {}): DiagramSpec => DiagramSpecSchema.parse({
  type: "xychart", nodes: [], edges: [],
  xychart: { ylabel: "人数（人）", categories, series: ["最大の想定", "現行", "見直し後"].map((name) => ({ kind: "bar", name, values: categories.map((_, i) => 1000 + i * 700) })), ...extra },
});
const theme = midnightExecutive();
const LONG = ["北部", "中部", "南部", "市外からの滞在者"];

type Drawn = { lines: string[]; pt: number; box: Box };
function texts(spec: DiagramSpec, w: number, h: number): Drawn[] {
  const out: Drawn[] = [];
  const t: DrawTarget = {
    background() {}, beginGroup() {}, endGroup() {}, wedge() {}, line() {}, shape() {},
    text: (runs, box) => { out.push({ lines: runs.map((r) => r.text), pt: Math.min(...runs.map((r) => r.fontSize)), box }); },
  };
  paintDiagram(t, spec, { omitTitle: true, region: { x: 1, y: 1, w, h } });
  return out;
}
const names = (d: Drawn[], cats: string[]) => d.filter((t) => cats.includes(t.lines.join("")) || cats.includes(t.lines.join(" ")));

describe("a name in two lines", () => {
  it("breaks where the line-break rules allow, as evenly as possible", () => {
    expect(twoLines("市外からの滞在者")).toEqual(["市外から", "の滞在者"]);
    expect(twoLines("New customers")).toEqual(["New", "customers"]);
    expect(twoLines("データセンター")[1]).not.toMatch(/^[ー、。]/);
  });
  it("never breaks inside a word or a number", () => {
    expect(twoLines("Internationalization")).toEqual(["Internationalization"]);
    expect(twoLines("2026")).toEqual(["2026"]);
  });
});

describe("the legend in a narrow place", () => {
  it("moves its entries together before it takes another row, and never closer than their names", () => {
    expect(legendPlaces(["実績", "計画"], 4).map((p) => [p.x, p.row])).toEqual([[0, 0], [1.7, 0]]); // as before where that is enough
    expect(legendRows(legendPlaces(["実績", "計画", "前年"], 3))).toBe(1);
    const long = ["避難者（最大の想定）", "定員（現行）", "定員（見直し後）"];
    const [a, b] = legendPlaces(long, 5);
    expect(b.row).toBe(0);
    expect(b.x - a.x).toBeGreaterThan(0.28 + Math.max(...long.map((n) => estTextWidth(n, 9))) / 72);
  });
  it("puts short names beside a long one, as PowerPoint's own legend, where columns would take a row each", () => {
    const places = legendPlaces(["満足", "どちらでもない", "不満"], 2.2);
    expect(places.map((p) => p.row)).toEqual([0, 0, 1]);
    expect(places[1].x).toBeGreaterThan(0.28 + estTextWidth("満足", 9) / 72);
    expect(places[1].x + 0.28 + places[1].w).toBeLessThanOrEqual(2.2);
  });
});

describe("a chart with one long category name", () => {
  it.each([[4.5, 3], [5.5, 3], [4.5, 4]])("in %f x %f in: all text 10pt or more, names apart and on the figure", (w, h) => {
    const d = texts(chart(LONG), w, h);
    expect(Math.min(...d.map((t) => t.pt))).toBeGreaterThanOrEqual(10);
    const shown = names(d, LONG);
    expect(shown).toHaveLength(4);
    const ink = shown.map((t) => {
      const tw = Math.max(...t.lines.map((l) => estTextWidth(l, t.pt))) / 72;
      const c = t.box.x + t.box.w / 2;
      expect(t.box.h).toBeGreaterThanOrEqual((t.lines.length * t.pt) / 72);
      return [c - tw / 2, c + tw / 2];
    });
    for (let i = 1; i < ink.length; i++) expect(ink[i][0]).toBeGreaterThan(ink[i - 1][1]);
    expect(ink[0][0]).toBeGreaterThanOrEqual(1);
    expect(ink[3][1]).toBeLessThanOrEqual(1 + w);
    // the legend starts below the second line
    const below = Math.max(...shown.map((t) => t.box.y + (t.box.h + (t.lines.length * t.pt) / 72) / 2));
    expect(d.find((t) => t.lines[0] === "現行")!.box.y).toBeGreaterThanOrEqual(below - 0.02);
  });

  it("an editable chart breaks the names too, and never turns them", async () => {
    const xml = async (w: number) => {
      const spec = chart(LONG);
      const region = { x: 1, y: 1, w, h: 4 };
      return (await buildNativeChartParts(chartSpecToNativeChart(spec, theme, region)!, region, 1)).chartXml;
    };
    expect((await xml(4.5)).match(/<c:catAx>[\s\S]*?<\/c:catAx>/)![0]).toContain('<a:bodyPr rot="0" vert="horz"/>');
    expect(await xml(11)).not.toContain('rot="0" vert="horz"');
  });

  it("keeps short names, and a place wide enough, on one line", () => {
    for (const t of names(texts(chart(["北部", "中部", "南部", "西部"]), 4.5, 3), ["北部", "中部", "南部", "西部"])) expect(t.lines).toHaveLength(1);
    for (const t of names(texts(chart(LONG), 11, 4), LONG)) expect(t.lines).toHaveLength(1);
  });

  it("two lines are taken only when they draw the chart larger", () => {
    const spec = chart(LONG);
    for (const [w, h] of [[3, 2], [4.5, 1.2], [6, 1.2], [9, 1.6]] as const) {
      const lay = computeXychartLayout(spec, 0, { w, h });
      const slot = (lay.x1 - lay.x0) / 4;
      const two = lay.nameDrop > 0;
      if (!two) expect(slot).toBeGreaterThanOrEqual(nameSlot(LONG, 1) - 1e-6);
      else expect(slot).toBeGreaterThanOrEqual(nameSlot(LONG, 2) - 1e-6);
    }
  });
});
