/** Colours of a chart on the bundled templates: told apart, the same in the words beside it, and lines out of the
 *  highlight that can still be followed (review in PowerPoint, #1223). */
import { beforeAll, describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { wrapWords } from "../src/engine/chart-names";
import { contrastRatio } from "../src/engine/contrast";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { paintDiagram } from "../src/engine/diagram-painter";
import type { DrawTarget } from "../src/engine/draw-target";
import { figureTheme } from "../src/engine/figure-backdrop";
import { layoutBlockShapeXml } from "../src/engine/layout-block-ooxml";
import { planLayoutBlock } from "../src/engine/layout-block-paint";
import { chartSpecToNativeChart } from "../src/engine/pptx-native-chart";
import { tellApart } from "../src/engine/series-colors";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";

const DIR = resolve(__dirname, "../public/templates/slide");
const bundled: { name: string; tpl: TemplateData }[] = [];
beforeAll(async () => {
  for (const f of readdirSync(DIR).filter((x) => x.endsWith(".pptx"))) bundled.push({ name: f, tpl: await loadTemplate(readFileSync(resolve(DIR, f))) });
});
const themeOf = (tpl: TemplateData) => figureTheme(`#${tpl.masterBgColor}`, tpl.themeColors);
const NAMES = ["accent1", "accent2", "accent3", "accent4", "accent5", "accent6"];

describe("the accents an author names", () => {
  it("are told apart and seen on every bundled template", () => {
    expect(bundled).toHaveLength(6);
    for (const { name, tpl } of bundled) {
      const named = themeOf(tpl).figure!.accents!;
      expect(Object.keys(named).sort(), name).toEqual(NAMES);
      NAMES.forEach((k, i) => {
        expect(contrastRatio(named[k], tpl.masterBgColor), `${name} ${k}`).toBeGreaterThanOrEqual(3);
        for (const o of NAMES.slice(0, i)) expect(tellApart(named[k], named[o]), `${name} ${o} ${named[o]} / ${k} ${named[k]}`).toBe(true);
      });
    }
  });
  it("two strengths of one yellow are not two colours, yellow and gray are", () => {
    expect(tellApart("#E3A63A", "#E5C385")).toBe(false);
    expect(tellApart("#E3A63A", "#A39E95")).toBe(true);
  });
  it("the first series of a chart are told apart too", () => {
    for (const { name, tpl } of bundled) {
      const s = themeOf(tpl).figure!.series!.slice(0, 5);
      s.forEach((c, i) => { for (const o of s.slice(0, i)) expect(tellApart(c, o), `${name} ${o} ${c}`).toBe(true); });
    }
  });
});

const THEME = { tx1: "2E3A46", dk1: "2E3A46", bg1: "FFFFFF", lt1: "FFFFFF", accent1: "0B6FB0", accent2: "2F7D5B", accent3: "0B6FB0", accent4: "5E6E7D", accent5: "4F5D6B", accent6: "1A2330" };
const CHART = "<diagram>\ntype: xychart\nnodes: []\nxychart:\n  colors: [{name: 中部, color: accent3}, {name: 関西, color: accent2}]\n  categories: [a, b]\n  series:\n    - {kind: line, name: 中部, values: [1, 2]}\n    - {kind: line, name: 関西, values: [2, 3]}\n</diagram>";
const block = (chart: string) => `<div style="display:flex; flex-direction:column"><h3 style="color:var(--accent3)">中部</h3><h3 style="color:var(--accent2)">関西</h3>${chart}</div>`;
const BOX = { x: 1, y: 1, w: 8, h: 5 };
const OPTS = { basePt: 16, themeColors: THEME };

describe("words beside a chart", () => {
  it("take the chart's colour where the template repeats an accent", async () => {
    const drawn = figureTheme("#FFFFFF", THEME).figure!.accents!.accent3.slice(1);
    expect(drawn).not.toBe(THEME.accent3);
    expect(planLayoutBlock(block(CHART), BOX, OPTS).colors).toMatchObject({ accent3: drawn, accent1: THEME.accent1, accent2: THEME.accent2 });
    const { xml } = await layoutBlockShapeXml(block(CHART), BOX, OPTS);
    expect(xml).toContain(`<a:srgbClr val="${drawn}"`);
    expect(xml).toContain('<a:schemeClr val="accent2"');
    expect(xml).not.toContain('<a:schemeClr val="accent3"');
  });
  it("keep the theme's colours without such a chart", async () => {
    for (const chart of ["", CHART.replace("accent3", "accent1")]) {
      expect(planLayoutBlock(block(chart), BOX, OPTS).charted).toEqual({});
      expect((await layoutBlockShapeXml(block(chart), BOX, OPTS)).xml).toContain('<a:schemeClr val="accent3"');
    }
  });
});

it("a line out of the highlight keeps a contrast of 3 with the page, in the shapes and in the native chart", () => {
  const spec = parseDiagramYaml("type: xychart\nnodes: []\nxychart:\n  highlight: [関西]\n  categories: [a, b, c]\n  series:\n    - {kind: line, name: 関西, values: [1, 2, 3]}\n    - {kind: line, name: 関東, values: [2, 2, 2]}\n    - {kind: line, name: 中部, values: [1, 1, 1]}\n")!;
  for (const { name, tpl } of bundled) {
    const theme = themeOf(tpl);
    const page = theme.diagram_style.slide_bg ?? "#FFFFFF";
    const colors = new Set<string>();
    const dt = { background() {}, beginGroup() {}, endGroup() {}, text() {}, shape() {}, line(_a, _b, o) { if ((o.width ?? 0) >= 2 && !o.dash) colors.add(String(o.color)); } } as Partial<DrawTarget> as DrawTarget;
    paintDiagram(dt, spec, { omitTitle: true, theme });
    const native = chartSpecToNativeChart(spec, theme)!.options.chartColors!.map((c) => `#${c}`);
    for (const c of native) expect(contrastRatio(c, page), `${name} ${c}`).toBeGreaterThanOrEqual(3);
    expect([...colors].sort(), name).toEqual([...new Set(native)].sort());
  }
});

it("a number keeps its unit in a narrow cell", () => {
  for (const w of [0.7, 0.75, 0.8]) for (const l of wrapWords("製造を 2 倍にして 600 店で売る", w, 9)) expect(l).not.toMatch(/\d$/);
});
