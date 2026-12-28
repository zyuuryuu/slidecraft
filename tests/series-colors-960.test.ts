/**
 * series-colors-960.test.ts — #960: グラフの系列の色はテンプレートのテーマから取り、互いに見分けられる。
 * AI への図の指示文は、テンプレートに合わない色コードを渡さない。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { BUILTIN_GANTT, BUILTIN_SERIES, DISTINCT, colorDistance, ganttColors, seriesColors } from "../src/engine/series-colors";
import { figureTheme } from "../src/engine/figure-backdrop";
import { contrastRatio } from "../src/engine/layout-block-paint";
import { diagramEditSystemPrompt, diagramSystemPrompt } from "../src/engine/diagram-type-prompts";
import { VALID_TYPES } from "../src/engine/schema-constants";
import { DiagramSpecSchema, type DiagramSpec } from "../src/engine/schema";
import { paintDiagram } from "../src/engine/diagram-painter";
import { chartSpecToNativeChart } from "../src/engine/pptx-native-chart";
import type { DrawTarget } from "../src/engine/draw-target";

const DIR = resolve(__dirname, "../public/templates/slide");
const bundled: Array<{ name: string; tpl: TemplateData }> = [];
beforeAll(async () => {
  for (const f of readdirSync(DIR).filter((x) => x.endsWith(".pptx"))) bundled.push({ name: f, tpl: await loadTemplate(readFileSync(resolve(DIR, f))) });
});
const themeOf = (tpl: TemplateData) => figureTheme(`#${tpl.masterBgColor}`, tpl.themeColors);

describe("#960 指示文", () => {
  it.each(VALID_TYPES)("%s: 色コードを渡さず、色は書かないよう頼む", (t) => {
    for (const prompt of [diagramSystemPrompt(t), diagramEditSystemPrompt(t)]) {
      expect(prompt).not.toMatch(/#[0-9A-Fa-f]{6}/);
      expect(prompt).toContain("Do NOT write colors");
    }
  });
});

describe("#960 系列の色", () => {
  it("同梱 6 テンプレ: 1 色目は accent1、どの 2 色も見分けられ、ページから浮く", () => {
    expect(bundled).toHaveLength(6);
    for (const { name, tpl } of bundled) {
      const s = themeOf(tpl).figure!.series!;
      expect(s[0], name).toBe(`#${tpl.themeColors!.accent1}`);
      expect(s.length, name).toBeGreaterThanOrEqual(10);
      for (let i = 0; i < s.length; i++) {
        expect(contrastRatio(s[i], tpl.masterBgColor), `${name} ${s[i]}`).toBeGreaterThanOrEqual(1.9);
        for (let j = 0; j < i; j++) expect(colorDistance(s[i], s[j]), `${name} ${s[j]} ${s[i]}`).toBeGreaterThanOrEqual(DISTINCT);
      }
    }
  });
  it("見分けられる accent は、テーマの順のまま使う（Office の標準の配色）", () => {
    const office = { accent1: "4472C4", accent2: "ED7D31", accent3: "A5A5A5", accent4: "FF0000", accent5: "5B9BD5", accent6: "70AD47" };
    expect(seriesColors(office, "#FFFFFF", "#000000").slice(0, 6)).toEqual(Object.values(office).map((c) => `#${c}`));
  });
  it("ガント: 予定・進行中・完了・重要を見分けられ、完了と重要の色は変わらない", () => {
    for (const { name, tpl } of bundled) {
      const g = ganttColors(themeOf(tpl).figure!.series);
      expect([g.done, g.crit]).toEqual([BUILTIN_GANTT.done, BUILTIN_GANTT.crit]);
      const all = Object.values(g);
      for (let i = 0; i < 4; i++) for (let j = 0; j < i; j++) expect(colorDistance(all[i], all[j]), `${name} ${all[j]} ${all[i]}`).toBeGreaterThanOrEqual(25);
    }
    expect(ganttColors(undefined)).toBe(BUILTIN_GANTT);
  });
  it("ガント: 進行中は緑にしない（完了に見えるため）。予定がどの色でも見分けられる", () => {
    const green = ["#8AB6A4", "#10B981", "#2F7A75"];
    for (const g of green) expect(ganttColors(["#0B6FB0", g]).active).toBe(BUILTIN_GANTT.active);
    const near = ganttColors(["#0891B2", "#10B981"]).active; // the built-in cyan is too close to the first colour
    expect([BUILTIN_GANTT.active, ...green]).not.toContain(near);
    expect(colorDistance(near, "#0891B2")).toBeGreaterThanOrEqual(25);
    expect(ganttColors(["#0B6FB0", "#8A5A1E"]).active).toBe("#8A5A1E");
  });
});

// ── 図形・編集できるグラフ・プレビューが同じ色を使う ──

const spec = (o: object): DiagramSpec => DiagramSpecSchema.parse({ nodes: [], edges: [], ...o });
const PIE = spec({ type: "pie", nodes: [5, 4, 3, 2].map((value, i) => ({ id: `n${i}`, label: `項目${i}`, value })) });
const XY = spec({ type: "xychart", xychart: { categories: ["Q1", "Q2"], series: [{ kind: "bar", name: "a", values: [1, 2] }, { kind: "bar", name: "b", values: [2, 3] }, { kind: "line", name: "c", values: [2, 2] }] } });
const RADAR = spec({ type: "radar", radar: { axes: ["x", "y", "z"], max: 5, series: [{ name: "a", values: [1, 2, 3] }, { name: "b", values: [3, 2, 1] }] } });
const GANTT = spec({ type: "gantt", gantt: { startDate: "2026-01-01", tasks: [{ name: "a", section: "s", start: 0, end: 5, status: "" }, { name: "b", section: "s", start: 5, end: 9, status: "active" }] } });
function fills(s: DiagramSpec, theme?: ReturnType<typeof figureTheme>): string[] {
  const out: string[] = [];
  const t: DrawTarget = {
    background() {}, beginGroup() {}, endGroup() {}, line() {}, text() {},
    wedge: (_x, _y, _r, _a, _b, o) => { out.push(String(o.fill)); },
    shape: (_k, _b, o) => { if (o.fill) out.push(String(o.fill)); },
  };
  paintDiagram(t, s, { omitTitle: true, theme });
  return [...new Set(out)];
}

describe("#960 描く側", () => {
  it("円・棒と折れ線・レーダーは、図形でも編集できるグラフでも、テンプレの系列の色を順に使う", () => {
    for (const { tpl } of bundled) {
      const theme = themeOf(tpl), series = theme.figure!.series!;
      for (const [s, n] of [[PIE, 4], [XY, 3], [RADAR, 2]] as const) {
        expect(fills(s, theme)).toEqual(series.slice(0, n));
        const native = chartSpecToNativeChart(s, theme)!;
        const used = native.parts ? native.parts.flatMap((p) => p.options.chartColors!.slice(0, p.data.length)) : native.options.chartColors!;
        expect(used.map((c) => `#${c}`)).toEqual(series.slice(0, n));
      }
      const g = ganttColors(series);
      expect(fills(GANTT, theme)).toEqual([g.planned, g.active]);
    }
  });
  it("テーマ色が読めないときは、これまでの色のまま", () => {
    expect(fills(PIE, figureTheme("#FFFFFF"))).toEqual(BUILTIN_SERIES.slice(0, 4));
    expect(fills(XY, figureTheme("#FFFFFF"))).toEqual(["#3B82F6", "#06B6D4", "#F59E0B"]);
    expect(fills(RADAR, figureTheme("#FFFFFF"))).toEqual(["#3B82F6", "#F59E0B"]);
    expect(fills(GANTT, figureTheme("#FFFFFF"))).toEqual(["#3B82F6", "#06B6D4"]);
  });
});
