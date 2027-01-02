/** #1334: in a ```layout block the font-size of an outer element reaches the paragraphs in it, as in CSS. */
import { describe, it, expect } from "vitest";
import { planLayoutBlock } from "../src/engine/layout-block-paint";
import type { Laid } from "../src/engine/layout-block-flex";

const BOX = { x: 0.8, y: 1.8, w: 11.7, h: 4.8 };
const texts = (l: Laid): Laid[] => (l.node.t === "text" ? [l] : l.kids.flatMap(texts));
const sizes = (src: string) => texts(planLayoutBlock(src, BOX, { basePt: 16 }).laid).map((t) => t.pt);

describe("font-size of an outer element", () => {
  it("is the size of the paragraphs in it, like color", () => {
    const [inherited, own] = sizes(`<div><div style="font-size:x-large"><p>外側で決めた文</p></div><p style="font-size:x-large">自分で決めた文</p></div>`);
    expect(inherited).toBe(own);
    expect(own).toBeCloseTo(25.6);
  });
  it("reaches bare text, list lines and deeper boxes, through flex and grid", () => {
    expect(sizes(`<div style="font-size:large; display:grid; grid-template-columns:1fr 1fr">直接の文<div style="display:flex"><div style="flex:1"><p>・棚を見直す</p></div></div></div>`)).toEqual([20, 20]);
  });
  it("gives way to the nearest size, and is not multiplied", () => {
    expect(sizes(`<div style="font-size:x-large"><div style="font-size:large"><p>内側の箱</p><p style="font-size:small">自分の大きさ</p></div></div>`)).toEqual([20, 12.8]);
  });
  it("leaves headings at the size of their tag", () => {
    expect(sizes(`<div style="font-size:small"><h2>見出し</h2><h3>小見出し</h3></div>`)).toEqual([25.6, 20]);
  });
  it("indents a list line by the size it is drawn at", () => {
    const at = (src: string) => texts(planLayoutBlock(src, BOX, { basePt: 16 }).laid)[0].bullet;
    expect(at(`<div style="font-size:x-large"><p>・棚</p></div>`)).toEqual(at(`<p style="font-size:x-large">・棚</p>`));
  });
});
