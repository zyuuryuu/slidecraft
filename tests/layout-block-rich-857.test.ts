/**
 * layout-block-rich-857.test.ts — #857 (ADR-0044 D4): bold / italic / coloured stretches inside one
 * heading or paragraph of a ```layout block. Same painter for the preview SVG and the PPTX; plain text
 * keeps the #854 output (golden in layout-block-854 unchanged).
 */
import { describe, it, expect } from "vitest";
import { parseLayoutBlock } from "../src/engine/layout-block-parse";
import { splitParts } from "../src/engine/layout-block-flex";
import { layoutBlock } from "../src/engine/layout-block-tighten";
import { paintLayoutBlock } from "../src/engine/layout-block-paint";
import { layoutBlockShapeXml } from "../src/engine/layout-block-ooxml";
import { renderPaintToSvg } from "../src/engine/svg-writer";
import { layoutBlockPrompt } from "../src/engine/layout-block-guide";

const BOX = { x: 1, y: 2, w: 9.6, h: 4.8 };
const svgOf = (src: string) => renderPaintToSvg((t) => { paintLayoutBlock(t, src, BOX, { basePt: 18 }); });
const textOf = (src: string) => {
  const n = parseLayoutBlock(src).root.children[0];
  if (n.t !== "text") throw new Error("not text");
  return n;
};

describe("parse", () => {
  it("joins Japanese runs without spurious spaces and keeps the styled stretch", () => {
    const n = textOf("<p>本文の<strong>一部</strong>だけ</p>");
    expect(n.text).toBe("本文の一部だけ");
    expect(n.runs).toEqual([{ text: "本文の" }, { text: "一部", bold: true }, { text: "だけ" }]);
  });

  it("keeps the spaces between English words, trims the ends; em/i italic, span colour + weight", () => {
    const n = textOf(`<p>  Make <em>it</em> <span style="color:var(--accent2); font-weight:bold">red</span>  </p>`);
    expect(n.text).toBe("Make it red");
    expect(n.runs).toEqual([
      { text: "Make " }, { text: "it", italic: true }, { text: " " },
      { text: "red", bold: true, color: { token: "accent2" } },
    ]);
    expect(parseLayoutBlock(`<p>a<i>b</i><b>c</b></p>`).issues).toEqual([]);
  });

  it("plain text has no runs (so it paints exactly as before)", () => {
    expect(textOf("<p>ただの本文</p>").runs).toBeUndefined();
    expect(textOf("<p>a <span>b</span> c</p>").runs).toBeUndefined();
  });
});

describe("wrap", () => {
  it("splitParts cuts runs at the wrapped lines (spaces dropped at the break)", () => {
    const runs = [{ text: "aa " }, { text: "bb cc", bold: true }, { text: " dd" }];
    expect(splitParts("aa bb cc dd", ["aa bb", "cc dd"], runs)).toEqual([
      [{ text: "aa " }, { text: "bb", bold: true }],
      [{ text: "cc", bold: true }, { text: " dd" }],
    ]);
  });

  it("a long paragraph's parts per line put back together give each line", () => {
    const src = `<div style="width:200px"><p>前半の文章が続きます。<strong>ここが強調される部分でかなり長い</strong>後半の文章もまだ続きます。</p></div>`;
    const laid = layoutBlock(parseLayoutBlock(src).root, BOX, { basePt: 18, issues: [] });
    const p = laid.kids[0].kids[0];
    expect(p.lines!.length).toBeGreaterThan(2);
    expect(p.parts!.map((ps) => ps.map((x) => x.text).join(""))).toEqual(p.lines);
    expect(p.parts!.flat().filter((x) => x.bold).map((x) => x.text).join("")).toBe("ここが強調される部分でかなり長い");
  });
});

describe("paint: preview SVG and PPTX agree", () => {
  const src = `<p>本文の<strong>一部</strong>だけ<span style="color:var(--accent2)">色</span></p>`;

  it("SVG has a bold tspan for the stretch only", () => {
    const svg = svgOf(src);
    expect(svg).toMatch(/<tspan[^>]*font-weight="700"[^>]*>一部<\/tspan>/);
    expect(svg).toMatch(/<tspan[^>]*fill="#[0-9A-Fa-f]{6}"[^>]*>色<\/tspan>/);
    expect(svg).not.toMatch(/font-weight="700"[^>]*>本文の/);
  });

  it("PPTX has b=1 on the middle run only, all in one paragraph", async () => {
    const { xml } = await layoutBlockShapeXml(src, BOX, { basePt: 18 });
    const runs = [...xml.matchAll(/<a:r><a:rPr([^>]*)>[\s\S]*?<a:t>([^<]*)<\/a:t><\/a:r>/g)].map((m) => [m[2], /\bb="1"/.test(m[1])]);
    expect(runs).toEqual([["本文の", false], ["一部", true], ["だけ", false], ["色", false]]);
    expect((xml.match(/<a:p>/g) ?? []).length).toBe(1);
  });

  it("PPTX writes the paragraph settings once, before the first run (a second <a:pPr> is not valid OOXML)", async () => {
    const { xml } = await layoutBlockShapeXml(`${src}<h3>見出しの<em>一部</em></h3>`, BOX, { basePt: 18 });
    const paras = xml.match(/<a:p>[\s\S]*?<\/a:p>/g) ?? [];
    expect(paras).toHaveLength(2);
    for (const p of paras) {
      expect(p.startsWith("<a:p><a:pPr ")).toBe(true);
      expect(p.match(/<a:pPr\b/g)).toHaveLength(1);
    }
  });

  it("a low-contrast coloured stretch is reported", () => {
    const issues: string[] = [];
    renderPaintToSvg((t) => { issues.push(...paintLayoutBlock(t, `<p>読める<span style="color:var(--bg1)">見えない</span></p>`, BOX, { basePt: 18, checkContrast: true }).map((i) => i.code)); });
    expect(issues).toContain("contrast");
  });
});

it("the AI guide names the inline tags", () => {
  expect(layoutBlockPrompt()).toMatch(/<strong>/);
  expect(layoutBlockPrompt()).toMatch(/<em>/);
});
