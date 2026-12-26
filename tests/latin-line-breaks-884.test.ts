/**
 * latin-line-breaks-884.test.ts — #884 (ADR-0044 D0): the preview of a ```layout paragraph breaks English at
 * the words PowerPoint does, because the lines are measured by the theme typeface's own widths.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { LATIN_WIDTHS } from "../src/engine/latin-widths";
import { faceAdvance } from "../src/engine/text-measure";
import { estTextWidth, wrapToWidth } from "../src/engine/draw-target";
import { diagramFontsFor, type DiagramFonts } from "../src/engine/diagram-fonts";
import { planLayoutBlock, paintLayoutBlock } from "../src/engine/layout-block-paint";
import { layoutBlockShapeXml } from "../src/engine/layout-block-ooxml";
import { renderPaintToSvg } from "../src/engine/svg-writer";
import { loadTemplate } from "../src/engine/template-loader";
import type { Laid } from "../src/engine/layout-block-flex";

const fontsOf = (heading: string, body = heading): DiagramFonts => diagramFontsFor({ majorLatin: heading, minorLatin: body });
const texts = (l: Laid): Laid[] => (l.node.t === "text" ? [l] : l.kids.flatMap(texts));
const linesOf = (src: string, fonts?: DiagramFonts, w = 12, basePt = 18) =>
  texts(planLayoutBlock(src, { x: 0, y: 0, w, h: 5 }, { basePt, fonts }).laid).map((l) => l.lines);

const S = "Make every slide easy to edit in PowerPoint later, without breaking the layout.";
/** The issue's slide: three equal cards, 16px gaps, 16px padding. */
const CARDS = `<div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:16px">${`<div style="padding:16px"><p>${S}</p></div>`.repeat(3)}</div>`;

describe("latin-widths", () => {
  it("every row holds the 95 printable ASCII characters", () => {
    for (const [k, v] of Object.entries(LATIN_WIDTHS)) {
      const n = v.split(" ").map(Number);
      expect(n, k).toHaveLength(95);
      expect(n.every((x) => x > 100 && x < 1300), k).toBe(true);
    }
  });
});

describe("faceAdvance", () => {
  it("reads the typeface's own widths, by either name of a Japanese typeface", () => {
    expect(faceAdvance("Arial")!("i")).toBe(0.222);
    expect(faceAdvance("Yu Gothic")!("a")).toBe(0.558);
    expect(faceAdvance("游ゴシック")!("a")).toBe(0.558);
    expect(faceAdvance("ＭＳ Ｐゴシック")!("a")).toBe(faceAdvance("MS PGothic")!("a"));
    expect(faceAdvance("Yu Gothic", true)!("a")).toBe(0.582);
    expect(faceAdvance("Yu Gothic UI", true)!("a")).toBe(0.522);
  });

  it("keeps CJK at 1em, takes an accented letter as its base letter, and is undefined for an unknown face", () => {
    const f = faceAdvance("Calibri")!;
    expect(f("本")).toBe(1);
    expect(f("é")).toBe(f("e"));
    expect(faceAdvance("Some Corporate Sans")).toBeUndefined();
    expect(faceAdvance(undefined)).toBeUndefined();
  });

  it("every bundled template's typefaces have widths", async () => {
    for (const name of ["技術報告_スタンダード水色", "セールスピッチ_Pitch", "エグゼクティブ_Executive", "マーケ_Campaign", "配布資料_公文書高密度", "ビジュアルデッキ_マガジン"]) {
      const f = diagramFontsFor((await loadTemplate(readFileSync(`public/templates/slide/${name}_TemplateOnly.pptx`))).themeFonts);
      expect(faceAdvance(f.heading), `${name}: ${f.heading}`).toBeDefined();
      expect(faceAdvance(f.body), `${name}: ${f.body}`).toBeDefined();
    }
  });
});

describe("a ```layout paragraph's lines", () => {
  it("the issue's sentence in a 1/3 card (Yu Gothic) breaks where PowerPoint does", () => {
    // The shared estimate alone gives the lines the issue reported.
    expect(linesOf(CARDS, undefined, 11.73, 16)[0]).toEqual(["Make every slide easy to", "edit in PowerPoint later,", "without breaking the layout."]);
    for (const lines of linesOf(CARDS, fontsOf("Yu Gothic"), 11.73, 16)) {
      expect(lines).toEqual(["Make every slide easy to edit in", "PowerPoint later, without", "breaking the layout."]);
    }
  });

  it("a wider typeface breaks earlier; a heading uses the heading typeface and its bold", () => {
    const src = `<div style="width:300px"><h3>${S}</h3></div>`;
    const calibri = linesOf(src, fontsOf("Calibri", "Arial"))[0]!, black = linesOf(src, fontsOf("Arial Black", "Arial"))[0]!;
    expect(black.length).toBeGreaterThan(calibri.length);
    const bold = faceAdvance("Calibri", true)!;
    const w = (l: string) => [...l].reduce((a, c) => a + bold(c), 0) * 18 * 1.25;
    for (const l of calibri) expect(w(l)).toBeLessThanOrEqual((300 / 96) * 72);
  });

  it("a bold run is measured at its bold widths", () => {
    const wrap = (inner: string) => linesOf(`<div style="width:300px"><p>${inner}</p></div>`, fontsOf("Verdana"))[0]!;
    expect(wrap(`<strong>${S}</strong>`)[0].length).toBeLessThan(wrap(S)[0].length);
    expect(wrap(`Make <strong>every slide</strong> easy`).join(" ")).toBe("Make every slide easy");
  });

  it("breaks after a hyphen inside a word, not after a minus sign", () => {
    const em = faceAdvance("Arial")!;
    expect(wrapToWidth("a very high-quality deck", 80, 10, { em })).toEqual(["a very high-", "quality deck"]);
    expect(wrapToWidth("the value is -5 now", 65, 10, { em }).join(" ")).toBe("the value is -5 now");
  });

  it("Japanese lines do not move, and an unknown typeface keeps the shared estimate", () => {
    const ja = `<div style="width:300px"><p>前半の文章が続きます。ここが強調される部分、後半の文章もまだまだ続きます。</p></div>`;
    expect(linesOf(ja, fontsOf("Yu Gothic"))).toEqual(linesOf(ja));
    expect(linesOf(CARDS, fontsOf("Some Corporate Sans"))).toEqual(linesOf(CARDS));
  });

  it("the box of a text that is not stretched is never narrower than its measured or estimated text", () => {
    const src = (t: string) => `<div style="display:flex; gap:8px"><p>${t}</p><p>x</p></div>`;
    for (const t of ["WWW MMM", "illicit"]) {
      const l = texts(planLayoutBlock(src(t), { x: 0, y: 0, w: 12, h: 2 }, { basePt: 18, fonts: fontsOf("Arial") }).laid)[0];
      const real = [...t].reduce((a, c) => a + faceAdvance("Arial")!(c), 0) * 18;
      expect(l.lines).toEqual([t]);
      expect(l.w * 72).toBeGreaterThanOrEqual(Math.max(real * 1.02, estTextWidth(t, 18)) - 1e-6);
    }
  });

  it("preview and export size the text box from the same lines", async () => {
    const box = { x: 0, y: 0, w: 4, h: 5 }, fonts = fontsOf("Yu Gothic"), src = `<div><p>${S}</p></div>`;
    const svg = renderPaintToSvg((t) => { paintLayoutBlock(t, src, box, { basePt: 18, fonts }); }, fonts);
    const { xml } = await layoutBlockShapeXml(src, box, { basePt: 18 }, fonts);
    const lines = (svg.match(/<tspan x=/g) ?? []).length;
    const cy = Number(xml.match(/<a:ext cx="\d+" cy="(\d+)"/)![1]);
    expect(cy / 914400).toBeCloseTo((lines * 18 * 1.25) / 72, 3);
  });
});
