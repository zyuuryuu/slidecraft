/** layout ブロックの中の、横向きの棒グラフと、その横に別に置いた数字の列: 数字がそれぞれの棒の高さに来る。 */
import { describe, it, expect } from "vitest";
import { planLayoutBlock } from "../src/engine/layout-block-paint";
import { layoutBlockFigures } from "../src/engine/layout-block-figures";
import { parseDiagramYaml } from "../src/engine/diagram-node-shrink";
import { computeXychartLayout } from "../src/engine/diagram-xychart";
import { EMBED_TOP, nativeChartRect } from "../src/engine/pptx-native-chart";
import type { Laid } from "../src/engine/layout-block-flex";

const BOX = { x: 0.8, y: 1.9, w: 11.7, h: 4.5 };
const CATS = ["味", "量", "速さ", "時間", "対応", "変更"];
const chart = (style = "stacked", horizontal = true) => `<diagram style="flex:1">
type: xychart
title: ""
nodes: []
xychart:
  horizontal: ${horizontal}
  style: ${style}
  categories: [${CATS.join(", ")}]
  series:
    - {kind: bar, name: 満足, values: [61, 55, 74, 47, 31, 38]}
    - {kind: bar, name: 不満, values: [12, 14, 8, 23, 41, 33]}
</diagram>`;
const column = (kids: string[], more = "width:120px; justify-content:space-between") => `<div style="display:flex; flex-direction:column; ${more}">${kids.map((k) => `<p>${k}</p>`).join("\n")}</div>`;
const row = (...kids: string[]) => `<div style="display:flex; flex:1; gap:16px">${kids.join("\n")}</div>`;
const NUMBERS = CATS.map((_, i) => `${40 + i}%`);

const plan = (src: string, basePt: number) => {
  const [figure] = layoutBlockFigures(src, BOX, { basePt }).figures;
  const spec = parseDiagramYaml(figure.yaml)!;
  const lay = computeXychartLayout(spec, EMBED_TOP, figure.region), at = nativeChartRect(spec, figure.region)!;
  const y = (v: number) => at.y + (v - lay.bbox.minY) * at.scale;
  return { figure, bars: lay.xlabels.map((l) => y(l.y ?? 0)), plot: [y(lay.yTop), y(lay.yBot)], kids: planLayoutBlock(src, BOX, { basePt }).laid.kids[0].kids };
};
const middles = (l: Laid) => l.kids.map((k) => k.y + k.h / 2);

describe.each([14, 16, 20])("横向きの棒と数字の列（本文 %ipt）", (basePt) => {
  it("見出しの下の数字は、それぞれの棒の高さに来る。見出しは動かず、グラフの枠を固定する", () => {
    const { figure, bars, kids } = plan(row(chart(), column(["重要と回答", ...NUMBERS])), basePt);
    middles(kids[1]).slice(1).forEach((m, i) => expect(m).toBeCloseTo(bars[i], 3));
    expect(kids[1].kids[0].y).toBeCloseTo(BOX.y, 3);
    expect(kids[1].kids[1].y).toBeGreaterThanOrEqual(kids[1].kids[0].y + kids[1].kids[0].h - 0.006);
    expect(figure.region.pinned).toBe(true);
  });

  it("グラフが見出しの付いた列の中にあってもそろう", () => {
    const { bars, kids } = plan(row(`<div style="display:flex; flex-direction:column; flex:1; gap:8px"><p>満足度の内訳</p>${chart()}</div>`, column(["重要", ...NUMBERS])), basePt);
    middles(kids[1]).slice(1).forEach((m, i) => expect(m).toBeCloseTo(bars[i], 3));
  });

  it("棒を等分にまとめる箱は、棒の並ぶ範囲を分け合う", () => {
    const groups = `<div style="display:flex; flex-direction:column; width:110px; gap:6px">${["商品", "届き方", "窓口"].map((t) => `<div style="flex:1; background:var(--accent1)"><p>${t}</p></div>`).join("")}</div>`;
    const { bars, plot, kids } = plan(row(groups, chart(), column(["重要", ...NUMBERS])), basePt);
    middles(kids[0]).forEach((m, i) => expect(m).toBeCloseTo((bars[2 * i] + bars[2 * i + 1]) / 2, 2));
    expect(kids[0].kids[0].y).toBeGreaterThanOrEqual(plot[0]);
    expect(kids[0].kids[2].y + kids[0].kids[2].h).toBeLessThanOrEqual(plot[1]);
  });

  it("数が違う列・間隔を空けない列・縦の棒では、書いたとおりに置く", () => {
    for (const src of [
      row(chart(), column(["甲", "乙", "丙"])),
      row(chart(), column(NUMBERS, "width:120px; gap:4px")),
      row(chart("stacked", false), column(NUMBERS)),
    ]) {
      const { figure, kids } = plan(src, basePt);
      expect(kids[1].kids[0].y).toBeCloseTo(BOX.y, 3);
      expect(figure.region.pinned).toBeUndefined();
    }
  });
});
