/**
 * waterfall-colors-1080.test.ts — #1080: 増減要因の図の増（緑）・減（赤）・合計は、どのテンプレートでも見分けられ、
 * 図形と編集できるグラフで同じ色になる。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { loadTemplate } from "../src/engine/template-loader";
import { BUILTIN_SERIES, BUILTIN_STEPS, DISTINCT, colorDistance, stepColors } from "../src/engine/series-colors";
import { figureTheme } from "../src/engine/figure-backdrop";
import { contrastRatio } from "../src/engine/layout-block-paint";
import { DiagramSpecSchema } from "../src/engine/schema";
import { paintDiagram } from "../src/engine/diagram-painter";
import { chartSpecToNativeChart } from "../src/engine/pptx-native-chart";
import type { ThemeConfig } from "../src/engine/theme";
import type { DrawTarget } from "../src/engine/draw-target";

const DIR = resolve(__dirname, "../public/templates/slide");
const themes: Array<{ name: string; page: string; theme: ThemeConfig }> = [];
beforeAll(async () => {
  for (const f of readdirSync(DIR).filter((x) => x.endsWith(".pptx"))) {
    const tpl = await loadTemplate(readFileSync(resolve(DIR, f)));
    for (const page of new Set([`#${tpl.masterBgColor}`, "#FFFFFF"])) themes.push({ name: `${f} ${page}`, page, theme: figureTheme(page, tpl.themeColors) });
  }
});

const WATERFALL = DiagramSpecSchema.parse({
  type: "xychart", nodes: [], edges: [],
  xychart: { style: "waterfall", totals: ["前", "後"], categories: ["前", "増", "減", "後"], series: [{ kind: "bar", values: [50, 20, -10, 60] }] },
});

/** The painted bars in order: total, up, down, total. */
function painted(theme?: ThemeConfig): string[] {
  const out: string[] = [];
  const t: DrawTarget = {
    background() {}, beginGroup() {}, endGroup() {}, line() {}, text() {}, wedge() {},
    shape: (_k, _b, o) => { if (o.fill) out.push(String(o.fill)); },
  };
  paintDiagram(t, WATERFALL, { omitTitle: true, theme });
  return out;
}

/** The colour as seen with deuteranopia / protanopia (Machado et al. 2009, severity 1). */
const CVD = {
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
};
function seen(color: string, matrix: number[][]): string {
  const n = parseInt(color.slice(1), 16);
  const lin = [n >> 16, (n >> 8) & 255, n & 255].map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return `#${matrix.map((r) => {
    const v = Math.min(1, Math.max(0, r[0] * lin[0] + r[1] * lin[1] + r[2] * lin[2]));
    return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)).toString(16).padStart(2, "0");
  }).join("")}`;
}

describe("#1080 増減要因の図の色", () => {
  it("内蔵テンプレート: 増・減・合計が互いに違い、背景に沈まない", () => {
    expect(themes.length).toBeGreaterThanOrEqual(6);
    for (const { name, page, theme } of themes) {
      const [total, up, down] = painted(theme);
      for (const [a, b] of [[up, down], [total, up], [total, down]]) expect(colorDistance(a, b), `${name} ${a} ${b}`).toBeGreaterThanOrEqual(35);
      for (const c of [total, up, down]) expect(contrastRatio(c, page), `${name} ${c}`).toBeGreaterThanOrEqual(1.9);
      expect(BUILTIN_SERIES.includes(total), `${name} の合計はテンプレートの色`).toBe(false);
      for (const m of Object.values(CVD)) expect(colorDistance(seen(up, m), seen(down, m)), name).toBeGreaterThanOrEqual(DISTINCT);
    }
  });
  it("図形と編集できるグラフで同じ色を使う", () => {
    for (const theme of [undefined, ...themes.map((t) => t.theme)]) {
      const [total, up, down] = painted(theme);
      const chart = chartSpecToNativeChart(WATERFALL, theme ?? figureTheme("#FFFFFF"))!;
      const colorOf = (series: string) => `#${chart.options.chartColors![chart.data.findIndex((d) => d.name === series)]}`;
      expect([colorOf("合計"), colorOf("増加"), colorOf("減少")]).toEqual([total, up, down]);
    }
    expect(painted()).toEqual([BUILTIN_STEPS.total, BUILTIN_STEPS.up, BUILTIN_STEPS.down, BUILTIN_STEPS.total]);
  });
  it("緑や赤の背景では、増と減の色を見えるところまで濃くするか薄くする", () => {
    for (const [page, far] of [["#10B981", "#000000"], ["#EF4444", "#FFFFFF"], ["#F87171", "#000000"]]) {
      const { up, down } = stepColors(BUILTIN_SERIES, page, far);
      for (const c of [up, down]) expect(contrastRatio(c, page), `${page} ${c}`).toBeGreaterThanOrEqual(1.9);
    }
  });
  it("ブランドの色が赤や緑でも、合計はそれと紛れない色になる", () => {
    expect(stepColors(["#E53935", "#12B886", "#5E35B1"], "#FFFFFF", "#000000").total).toBe("#5E35B1");
  });
});
