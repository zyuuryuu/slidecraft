/**
 * layout-text-reflow-881.test.ts — #881 (ADR-0044 D0): a heading / paragraph of a ```layout block is ONE
 * PowerPoint paragraph that PowerPoint wraps (editing reflows it); the preview keeps the layout engine's
 * estimated lines. The text between two estimated lines (the space the wrap dropped) is put back.
 */
import { describe, it, expect } from "vitest";
import { lineJoins } from "../src/engine/layout-block-flex";
import { layoutBlockShapeXml } from "../src/engine/layout-block-ooxml";
import { paintLayoutBlock } from "../src/engine/layout-block-paint";
import { renderPaintToSvg } from "../src/engine/svg-writer";

const BOX = { x: 1, y: 1, w: 8, h: 4 };
const JA = `<div style="width:300px"><p>前半の文章が続きます。<strong>ここが強調される部分</strong>後半の文章もまだまだ続きます。</p></div>`;
const EN = `<div style="width:260px"><p>Make every slide easy to edit in PowerPoint later on</p></div>`;
const paras = (xml: string) => xml.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? [];
const texts = (p: string) => [...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join("");

describe("lineJoins", () => {
  it("is the source text between consecutive lines (the dropped break space, or nothing)", () => {
    expect(lineJoins("aa bb cc", ["aa", "bb cc"])).toEqual([" "]);
    expect(lineJoins("あいうえお", ["あいう", "えお"])).toEqual([""]);
    expect(lineJoins("x", ["x"])).toEqual([]);
  });
});

describe("export: one paragraph per heading / paragraph", () => {
  it("a wrapped Japanese paragraph is one <a:p> with no <a:br>, its text whole, its bold run kept", async () => {
    const { xml } = await layoutBlockShapeXml(JA, BOX, { basePt: 18 });
    const ps = paras(xml).filter((p) => p.includes("<a:t>"));
    expect(ps).toHaveLength(1);
    expect(xml).not.toContain("<a:br");
    expect(texts(ps[0])).toBe("前半の文章が続きます。ここが強調される部分後半の文章もまだまだ続きます。");
    expect(ps[0]).toMatch(/<a:rPr[^>]*\bb="1"[^>]*>[\s\S]*?<a:t>[^<]*強調[^<]*<\/a:t>/);
  });

  it("an English paragraph gets its break spaces back", async () => {
    const { xml } = await layoutBlockShapeXml(EN, BOX, { basePt: 18 });
    const ps = paras(xml).filter((p) => p.includes("<a:t>"));
    expect(ps).toHaveLength(1);
    expect(texts(ps[0])).toBe("Make every slide easy to edit in PowerPoint later on");
  });

  it("the preview still draws the estimated lines (several tspans)", () => {
    const svg = renderPaintToSvg((t) => { paintLayoutBlock(t, EN, BOX, { basePt: 18 }); });
    expect((svg.match(/<tspan x=/g) ?? []).length).toBeGreaterThan(1);
  });
});
