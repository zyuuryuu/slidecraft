/**
 * kinsoku-928.test.ts — #928 (ADR-0044 D0): a ```layout paragraph's preview lines follow PowerPoint's Japanese
 * line-break rules, and the export writes the paragraph settings those rules depend on.
 */
import { describe, it, expect } from "vitest";
import { wrapToWidth } from "../src/engine/draw-target";
import { joinUnbreakable } from "../src/engine/line-break-rules";
import { diagramFontsFor } from "../src/engine/diagram-fonts";
import { planLayoutBlock } from "../src/engine/layout-block-paint";
import { layoutBlockShapeXml } from "../src/engine/layout-block-ooxml";
import type { Laid } from "../src/engine/layout-block-flex";

const JA = "新しい PowerPoint テンプレートを使うと、AI が作った資料も Microsoft 365 でそのまま編集できます。";
const flow = {};
const texts = (l: Laid): Laid[] => (l.node.t === "text" ? [l] : l.kids.flatMap(texts));

describe("wrapToWidth with PowerPoint's paragraph rules", () => {
  it("moves the character before 、。 down with it", () => {
    expect(wrapToWidth("あいうえお。", 50, 10)).toEqual(["あいうえお", "。"]); // the shared wrap, unchanged
    expect(wrapToWidth("あいうえお。", 50, 10, flow)).toEqual(["あいうえ", "お。"]);
    expect(wrapToWidth("あいうえ」。か", 50, 10, flow)).toEqual(["あいう", "え」。か"]);
  });

  it("keeps an opening bracket with what follows, small kana and ー with what precedes", () => {
    expect(wrapToWidth("あいうえ「かき」", 50, 10, flow)).toEqual(["あいうえ", "「かき」"]);
    expect(wrapToWidth("あいうえサーバ", 50, 10, flow)).toEqual(["あいうえ", "サーバ"]);
    expect(wrapToWidth("あいうえキャラ", 50, 10, flow)).toEqual(["あいうえ", "キャラ"]);
  });

  it("keeps punctuation with an English word, and never loses text when a run cannot fit", () => {
    expect(joinUnbreakable(["あ", "AI", "、", " ", "（", "x"])).toEqual(["あ", "AI、", " ", "（x"]);
    expect(wrapToWidth("ーーーーーーーー", 50, 10, flow).join("")).toBe("ーーーーーーーー");
  });
});

describe("a ```layout paragraph", () => {
  it("the issue's sentence never starts a line with 、 or 。, at any width, typeface known or not", () => {
    for (const fonts of [undefined, diagramFontsFor({ majorLatin: "Yu Gothic", minorLatin: "Yu Gothic" })]) {
      for (let px = 120; px <= 900; px += 7) {
        const { laid } = planLayoutBlock(`<div style="width:${px}px"><p>${JA}</p></div>`, { x: 0, y: 0, w: 12, h: 5 }, { basePt: 18, fonts });
        const lines = texts(laid)[0].lines!;
        expect(lines.filter((l) => /^[、。]/.test(l)), `${px}px`).toEqual([]);
        expect(lines.join("").replace(/ /g, "")).toBe(JA.replace(/ /g, ""));
      }
    }
  });

  it("the export states the settings the lines were broken by, on every paragraph", async () => {
    const { xml } = await layoutBlockShapeXml(`<div><h3>見出し</h3><p>${JA}</p></div>`, { x: 0, y: 0, w: 4, h: 4 }, { basePt: 18 });
    const pPr = (xml.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? []).filter((p) => p.includes("<a:t>")).map((p) => p.match(/<a:pPr[^>]*>/)?.[0]);
    expect(pPr).toHaveLength(2);
    for (const p of pPr) expect(p).toMatch(/eaLnBrk="1" latinLnBrk="0" hangingPunct="0"/);
  });
});
