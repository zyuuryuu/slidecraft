/** 本文が枠に入るかの見積もりは、テンプレートの枠の余白と、PowerPoint の行の高さ（1.2em）で数える。 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { bodyTextFit, bodyTextHeightPt, paragraphWidthIn } from "../src/engine/text-fit";
import { placeholderFitBox } from "../src/engine/template-catalog";
import { DEFAULT_INSETS } from "../src/engine/text-insets";
import { LINE_HEIGHT } from "../src/engine/title-fit";
import { renderParagraph } from "../src/components/slide-paragraph";
import type { Paragraph } from "../src/engine/slide-schema";
import type { PlaceholderStyle } from "../src/engine/template-loader";

const lines = (n: number): Paragraph[] => Array.from({ length: n }, () => ({ segments: [{ text: "本文" }] }));
/** 20pt の 10 行（240pt）と、上下 0.05in ずつの余白でちょうど埋まる枠。 */
const box = { w: 8, h: 240 / 72 + 0.1 + 1e-6, fontSize: 20 };
const fits = (n: number, style: Parameters<typeof bodyTextFit>[1]) => {
  const f = bodyTextFit(lines(n), style);
  return f.lines <= f.maxLines;
};

describe("枠の余白", () => {
  it("書いていなければ上下 0.05in ずつ（OOXML の既定）で数える", () => {
    expect(bodyTextHeightPt(lines(10), box)).toBeCloseTo(240, 6);
    expect(fits(10, box)).toBe(true);
    expect(fits(11, box)).toBe(false);
    expect(fits(10, { ...box, insets: { ...DEFAULT_INSETS } })).toBe(true);
  });

  it("テンプレートの余白が広ければ、その分だけ入る量が減る", () => {
    const insets = { l: 0.5, t: 0.2, r: 0.5, b: 0.2 };
    expect(fits(10, { ...box, insets })).toBe(false);
    expect(fits(9, { ...box, insets })).toBe(true);
    expect(paragraphWidthIn(lines(1)[0], { ...box, insets })).toBeCloseTo(8 - 0.8, 6);
  });

  it("余白が 0 なら、上下いっぱいまで入る", () => {
    const flat = { ...box, h: 240 / 72 + 1e-6 };
    expect(fits(10, flat)).toBe(false);
    expect(fits(10, { ...flat, insets: { l: 0, t: 0, r: 0, b: 0 } })).toBe(true);
  });

  it("AI へ渡す容量（placeholderFitBox）と溢れの診断が、同じ行数を数える", () => {
    for (const insets of [undefined, { l: 0, t: 0, r: 0, b: 0 }, { l: 0.3, t: 0.25, r: 0.3, b: 0.1 }]) {
      const style = { ...box, h: 4.1, insets };
      const { charsPerLine, maxLines } = placeholderFitBox(style);
      expect(maxLines).toBe(Math.floor(bodyTextFit(lines(1), style).maxLines));
      expect(charsPerLine).toBe(Math.floor(((paragraphWidthIn(lines(1)[0], style) - 0.2) * 72) / style.fontSize));
    }
  });
});

it("プレビューの行の高さは、見積もりと同じ 1.2em", () => {
  const style = { ...box, x: 0, y: 0, levelSpacing: [{ marL: 0, indent: 0, line: 1.5 }] } as unknown as PlaceholderStyle;
  const html = renderToStaticMarkup(renderParagraph(lines(1), 0, style, 72, ""));
  const drawn = Number(html.match(/line-height:([\d.]+)/)?.[1]);
  expect(drawn * style.fontSize).toBeCloseTo(bodyTextHeightPt(lines(1), style), 6);
  expect(drawn).toBeCloseTo(LINE_HEIGHT * 1.5, 6);
});
