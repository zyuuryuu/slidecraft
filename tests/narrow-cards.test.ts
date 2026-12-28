/** narrow-cards.test.ts — cards on a company template: less space beside the text where a word would break in two, and a
 *  conclusion line that starts where the cards do (found on the sample deck reviewed in PowerPoint). */
import { describe, it, expect } from "vitest";
import { drawnSlide } from "../src/engine/group-draw";
import { layoutBlockBasePt, layoutBlockBox, planLayoutBlock } from "../src/engine/layout-block-paint";
import { readsBadly } from "../src/engine/layout-block-lines";
import type { Laid } from "../src/engine/layout-block-flex";
import { parseMd } from "../src/engine/md-parser";
import { withTakeawayBand } from "../src/engine/takeaway-band";
import type { LayoutInfo } from "../src/engine/template-loader";

const insets = { l: 0.1, t: 0.05, r: 0.1, b: 0.05 };
const layout = (w: number) => ({
  index: 1, name: "タイトルとコンテンツ", decorations: [], images: [], staticTexts: [],
  placeholders: [["0", "title", 0.4, 0.85], ["1", "body", 1.6, 4.95]].map(([idx, type, y, h]) => ({ idx, type, name: type, shapeXml: "<p:sp><p:spPr/></p:sp>", style: { x: 0.7, y, w, h, fontSize: 20, fontColor: "000000", insets } })),
} as unknown as LayoutInfo);
const steps = (third: string) => parseMd(`# 4段階で広げる\n\n<!-- step -->\n### 準備\n- 棚の配置を見直す\n- 端末を手配する\n\n<!-- step -->\n### 先行\n- ${third}\n- 毎週、数字を確認\n\n<!-- step -->\n### 展開\n- 残り4拠点へ順に導入\n- 先行拠点から応援\n\n<!-- step -->\n### 定着\n- 効果を毎月公開\n`).slides[0];
const texts = (l: Laid): string[][] => (l.node.t === "text" ? [l.lines ?? []] : l.kids.flatMap(texts));

describe("cards on a company template", () => {
  it("give up space beside the text when a word would break in two, and only then", () => {
    const l = layout(11.93);
    const lines = (t: string) => {
      const code = drawnSlide(steps(t), l).code!.content;
      const body = l.placeholders[1];
      return { pad: Number(/padding:(?:\d+px )?(\d+)px/.exec(code)![1]), lines: texts(planLayoutBlock(code, layoutBlockBox(body), { basePt: layoutBlockBasePt(body) }).laid) };
    };
    const cut = lines("第2・第3倉庫で開始し、第4・第5倉庫で端末を配る");
    expect(cut.lines.filter((x) => readsBadly(x.join(""), x))).toEqual([]);
    expect(cut.pad).toBe(14);
    const short = lines("第2・第3倉庫で開始"); // one line more is enough here, so the space stays
    expect(short.lines.filter((x) => readsBadly(x.join(""), x))).toEqual([]);
    expect(short.pad).toBe(20);
    expect(lines("2倉庫で開始").pad).toBe(20);
  });

  it("the conclusion line starts and ends where the cards do", () => {
    const l = layout(11.93);
    const slide = parseMd("# 本日の結論\n\n<!-- kpi -->\n### 作業時間\n6.2分\n\n<!-- kpi -->\n### 誤出荷率\n0.03%\n\nTakeaway: 全拠点への展開を提案する\n").slides[0];
    const { rect } = withTakeawayBand(drawnSlide(slide, l), l).takeawayBand!;
    const box = layoutBlockBox(l.placeholders[1]);
    expect([rect.x, rect.w]).toEqual([box.x, expect.closeTo(box.w, 9)]);
    const table = parseMd("# 表\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nTakeaway: 全拠点\n").slides[0];
    expect(withTakeawayBand(table, l).takeawayBand!.rect.x).toBe(0.7);
  });
});
