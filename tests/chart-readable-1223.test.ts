/** Charts that can be read beside the slide's text (review in PowerPoint, #1223): the size of their words, the numbers of
 *  thin stacked pieces, a waterfall's numbers as written, and the height the bars get. */
import { describe, expect, it } from "vitest";
import { wrapWords } from "../src/engine/chart-names";
import { figureTooSmall, parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { computeScatterLayout } from "../src/engine/diagram-scatter";
import { computeXychartLayout, fadesOf } from "../src/engine/diagram-xychart";
import { fitTransform } from "../src/engine/draw-target";
import { figureTheme } from "../src/engine/figure-backdrop";
import { chartSpecToNativeChart } from "../src/engine/pptx-native-chart";
import type { DiagramSpec } from "../src/engine/schema";
import { dimColor, namedAccents, tellApart } from "../src/engine/series-colors";
import { contrastRatio } from "../src/engine/contrast";
import { digits } from "../src/engine/stacked-values";
import { cross } from "../src/engine/xychart-labels";

const THEME = figureTheme("#FFFFFF", { dk1: "2E3A46", lt1: "FFFFFF", tx1: "2E3A46", bg1: "FFFFFF", accent1: "0B6FB0", accent2: "2F7D5B" });
const chart = (body: string): DiagramSpec => parseDiagramYaml(`type: xychart\nnodes: []\nxychart:\n${body}`)!;
const REGION = { x: 0.8, y: 1.8, w: 9, h: 4 };

const STACK = `  style: stacked
  labels: true
  categories: [注文, 確認, 製造, 検品]
  series:
    - {kind: bar, name: 作業, values: [0.3, 0.5, 1.5, 0.4]}
    - {kind: bar, name: 待ち, values: [0.7, 5.5, 0.5, 0.6]}`;
const many = (n: number) => `  style: stacked
  labels: true
  categories: [${Array.from({ length: n }, (_, i) => `項目${i + 1}`).join(", ")}]
  series:
    - {kind: bar, name: 甲, values: [${Array.from({ length: n }, () => 1250).join(", ")}]}
    - {kind: bar, name: 乙, values: [${Array.from({ length: n }, () => 90000).join(", ")}]}`;

describe("numbers of thin stacked pieces", () => {
  for (const sideways of [false, true]) {
    it(`stand beside the bar without touching anything (${sideways ? "sideways" : "upright"})`, () => {
      const lay = computeXychartLayout(chart(STACK + (sideways ? "\n  horizontal: true" : "")), 0.8, { w: 7, h: 3 });
      expect(lay.unwritten).toEqual([]);
      const aside = lay.values.filter((v) => v.aside);
      expect(aside.length).toBeGreaterThan(0);
      for (const v of aside) for (const b of lay.bars) expect(cross(digits(v), b), v.text).toBe(false);
      lay.values.forEach((v, i) => { for (const o of lay.values.slice(0, i)) expect(cross(digits(v), digits(o)), `${v.text} / ${o.text}`).toBe(false); });
      // all of one size: what fits its piece is not shrunk to fit
      expect(new Set(lay.values.map((v) => v.pt)).size).toBe(1);
    });
  }
  it("are moved to the same places in the native chart", () => {
    const spec = chart(STACK);
    const lay = computeXychartLayout(spec, 0.8, REGION);
    const nc = chartSpecToNativeChart(spec, THEME, REGION)!;
    const series = Object.values(nc.series!).map((s) => s.labels);
    for (const si of [0, 1]) {
      const moved = lay.values.filter((v) => v.aside && v.piece?.si === si).map((v) => v.piece!.ci).sort();
      expect(Object.keys(series[si]?.shiftX ?? {}).map(Number).sort()).toEqual(moved);
      for (const ci of moved) expect(series[si]!.shiftX![ci]).toBeGreaterThan(0);
    }
    expect(nc.options.layout).toBeDefined(); // the places count from the painter's plot
  });
  // PowerPoint draws the bars itself, from the gap between them: once thicker than the painter's, they ran under the numbers
  it.each([["upright", ""], ["sideways", "\n  horizontal: true"]])("stand clear of the bars PowerPoint draws, on either side (%s)", (_, extra) => {
    for (const region of [REGION, { x: 1, y: 1, w: 7, h: 3 }, { x: 1, y: 1, w: 5, h: 4.5 }]) {
      const spec = chart(STACK + extra);
      const lay = computeXychartLayout(spec, 0.8, region);
      const nc = chartSpecToNativeChart(spec, THEME, region)!;
      const bars = nc.types?.find((t) => t.type === "bar")?.options ?? nc.options;
      const across = extra ? lay.yBot - lay.yTop : lay.x1 - lay.x0;
      const thick = across / spec.xychart!.categories.length / (1 + bars.barGapWidthPct! / 100);
      const frame = extra ? lay.bbox.maxY - lay.bbox.minY : lay.bbox.maxX - lay.bbox.minX;
      let seen = 0;
      Object.values(nc.series!).forEach(({ labels }, si) => {
        for (const v of lay.values.filter((a) => a.aside && a.piece?.si === si)) {
          const shift = Math.abs((extra ? labels!.shiftY! : labels!.shiftX!)[v.piece!.ci]) * frame;
          const half = (extra ? digits(v).h : digits(v).w) / 2;
          expect(shift - half, `${v.text} in ${region.w} x ${region.h}`).toBeGreaterThan(thick / 2);
          seen++;
        }
      });
      expect(seen).toBeGreaterThan(0);
    }
  });
  it("say so when there is no room for them at all", () => {
    const spec = chart(many(14));
    const region = { x: 1, y: 1, w: 4.5, h: 3 };
    const lay = computeXychartLayout(spec, 0.8, region);
    expect(lay.unwritten.length).toBeGreaterThan(0);
    const labels = Object.values(chartSpecToNativeChart(spec, THEME, region)!.series!)[0].labels!;
    for (const u of lay.unwritten) expect(labels.pointFormats![u.ci]).toBe(";;;");
    expect(figureTooSmall(spec, region, "枠")).toMatch(new RegExp(`薄い段の数字 ${lay.unwritten.length} 件が.*描かれません: 項目\\d+・甲 = 1,250`));
    expect(figureTooSmall(chart(STACK), REGION, "枠")).toBeUndefined();
  });
});

it("a waterfall's numbers are written as they are given, in both forms", () => {
  const spec = chart("  style: waterfall\n  labels: true\n  totals: [始, 終]\n  categories: [始, 増, 減, 終]\n  series:\n    - {kind: bar, name: 利益, values: [14, 1.5, -2, 13.5]}");
  expect(computeXychartLayout(spec, 0.8).values.map((v) => v.text)).toEqual(["14", "+1.5", "-2", "13.5"]);
  const labels = Object.values(chartSpecToNativeChart(spec, THEME)!.series!).find((s) => s.labels)!.labels!;
  expect(labels.pointFormats).toEqual({ 0: "#,##0", 1: '"+"#,##0.0;"+"#,##0.0', 2: '"-"#,##0;"-"#,##0', 3: "#,##0.0" });
});

describe("size", () => {
  const spec = chart("  labels: true\n  categories: [春, 夏, 秋]\n  series:\n    - {kind: bar, name: 売上, values: [21, 14, 9]}");
  const drawnPt = (textPt?: number) => { const r = { ...REGION, textPt }; return 9 * fitTransform(computeXychartLayout(spec, 0.8, r).bbox, r).scale; };
  it("names come to 0.8 of the text around the chart, never below 12pt where there is room", () => {
    expect(drawnPt(18)).toBeCloseTo(14.4, 1);
    expect(drawnPt(16)).toBeCloseTo(12.8, 1);
    expect(drawnPt(12)).toBeCloseTo(12, 1);
    expect(drawnPt()).toBeCloseTo(12, 1);
  });
  it("without numbers on the axis the tallest bar takes the whole height", () => {
    const table = chart("  labels: true\n  categories: [春, 夏]\n  series:\n    - {kind: bar, name: 売上, values: [21, 14]}\n  table:\n    - {name: 伸び, values: [+3%, +1%]}");
    const lay = computeXychartLayout(table, 0.8, REGION);
    expect(lay.range.ymax).toBe(21);
    expect(Math.min(...lay.bars.map((b) => b.y))).toBeCloseTo(lay.yTop, 5);
  });
});

it("no line of the words in a chart begins with 、", () => {
  for (let w = 0.4; w < 1.6; w += 0.05) for (const l of wrapWords("製造を2倍、600店へ、来年まで", w, 9)) expect(l, w.toFixed(2)).not.toMatch(/^、/);
});

it("two light grays of a template are not two series, and a faded thin line keeps some way above 3", () => {
  const dark = { accent1: "E3A63A", accent2: "CFC9BC", accent3: "E3A63A", accent4: "A39E95", accent5: "B9B5AC", accent6: "FFFFFF" };
  const named = namedAccents(dark, [], "#26262C");
  expect(named.accent2).toBe("#CFC9BC");
  expect(named.accent4).not.toBe("#A39E95");
  expect(tellApart(named.accent2, named.accent4)).toBe(true);
  expect(contrastRatio(named.accent2, named.accent4)).toBeGreaterThan(1.8);
  const theme = figureTheme("#26262C", { ...dark, dk1: "FFFFFF", lt1: "26262C", tx1: "FFFFFF", bg1: "26262C" });
  for (const c of Object.values(named)) expect(contrastRatio(dimColor(c, theme, true), "#26262C"), c).toBeGreaterThanOrEqual(3.3);
});

describe("out of the highlight", () => {
  const spec = chart("  style: stacked\n  horizontal: true\n  labels: true\n  highlight: [審査]\n  categories: [審査, 設定, 教育]\n  series:\n    - {kind: bar, name: 作業, values: [3, 5, 4]}\n    - {kind: bar, name: 待ち, values: [14, 4, 2]}");
  for (const [page, colors] of [["#FFFFFF", { dk1: "2E3A46", lt1: "FFFFFF", tx1: "2E3A46", bg1: "FFFFFF", accent1: "0B6FB0", accent2: "2F7D5B" }], ["#26262C", { dk1: "FFFFFF", lt1: "26262C", tx1: "FFFFFF", bg1: "26262C", accent1: "E3A63A", accent2: "CFC9BC" }], ["#2F3036", { dk1: "FFFFFF", lt1: "2F3036", accent1: "E3A63A", accent2: "9F7429" }]] as const) {
    it(`the pieces of a bar stay apart, in both forms (${page})`, () => {
      const theme = figureTheme(page, colors);
      const nc = chartSpecToNativeChart(spec, theme, REGION)!;
      const [a, b] = [0, 1].map((si) => `#${nc.series![si].pointColors![1]}`);
            expect(contrastRatio(a, b)).toBeGreaterThanOrEqual(1.25);
      for (const c of [a, b]) expect(contrastRatio(c, page)).toBeGreaterThanOrEqual(page === "#FFFFFF" ? 1.45 : 2.2);
      const fills: string[] = [];
      const lay = computeXychartLayout(spec, 0.8, REGION, theme.figure!.series, theme.figure!.steps, theme.figure!.accents);
      const fade = fadesOf(lay, theme);
      for (const bar of lay.bars) if (bar.dim) fills.push(fade(bar.color).toUpperCase());
      expect(new Set(fills)).toEqual(new Set([a.toUpperCase(), b.toUpperCase()]));
    });
  }
});

it("the name of a point keeps off the axis that runs through the plot", () => {
  const spec = parseDiagramYaml("type: scatter\nnodes: []\nscatter:\n  xlabel: 成長率\n  ylabel: 利益率\n  series:\n    - {name: 事業, points: [{x: -14, y: 20, label: 機器, size: 30}, {x: 55, y: 48, label: クラウド, size: 80}, {x: 3, y: 62, label: 保守, size: 30}]}")!;
  const lay = computeScatterLayout(spec, 0.8, { w: 7, h: 4.5 });
  for (const { label } of lay.marks) expect(label!.box.x < lay.axisX && label!.box.x + label!.box.w > lay.axisX, label!.text).toBe(false);
});

it("words under an upright chart are centred on their bars, and the highlight band holds the number beside its bar", () => {
  const lay = computeXychartLayout(chart(`${STACK}\n  highlight: [確認]\n  table:\n    - {name: 原因, values: [電話を手で写す, 返品が画面に出ない, 段取りが変わる, 場所が1つだけ]}`), 0.8, { w: 7, h: 4 });
  const words = lay.marks!.table!.cells.filter((c) => !c.head);
  expect(words.map((c) => c.align)).toEqual(words.map(() => "center"));
  const band = lay.marks!.table!.bands[0].box;
  const beside = lay.values.filter((v) => v.aside).map(digits).filter((d) => d.x < band.x + band.w && d.x + d.w > band.x);
  expect(beside.length).toBeGreaterThan(0);
  for (const d of beside) expect(d.x + d.w).toBeLessThanOrEqual(band.x + band.w + 1e-9);
});
