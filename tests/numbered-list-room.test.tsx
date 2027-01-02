/**
 * numbered-list-room.test.tsx — 番号付きの箇条書き: 番号と文がくっつかない字下げと、2 列に組んだときの通し番号。
 * プレビュー・書き出し・溢れの見積もりが同じ値を読む（R8）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { renderToStaticMarkup } from "react-dom/server";
import JSZip from "jszip";
import { SlideCard } from "../src/components/SlidePreview";
import { autoSelectLayout, loadTemplate } from "../src/engine/template-loader";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { buildCatalog } from "../src/engine/template-catalog";
import { parseMd } from "../src/engine/md-parser";
import { generatePptx } from "../src/engine/placeholder-filler";
import { paragraphToOoxml } from "../src/engine/md-to-ooxml";
import { indentAttrs, paragraphIndent, parseLevelSpacing, withNumberRoom } from "../src/engine/list-indent";
import { orderedNumbers } from "../src/engine/list-markers";
import type { Paragraph } from "../src/engine/slide-schema";

const numbered = (n: number, level?: number): Paragraph[] =>
  Array.from({ length: n }, (_, i) => ({ bullet: true, ordered: true, segments: [{ text: `項目${i + 1}` }], ...(level ? { level } : {}) }));
const dot: Paragraph = { bullet: true, segments: [{ text: "点" }] };
const narrow = { fontSize: 13.5, levelSpacing: parseLevelSpacing(`<a:lvl1pPr marL="203200" indent="-203200"/>`) }; // 16pt
const office = { fontSize: 28, levelSpacing: parseLevelSpacing(`<a:lvl1pPr marL="228600" indent="-228600"/>`) }; // 18pt
const wide = { fontSize: 16, levelSpacing: parseLevelSpacing(`<a:lvl1pPr marL="342900" indent="-342900"/>`) }; // 27pt

describe("番号の字下げ", () => {
  it("番号の幅と少しの間より狭い字下げだけを広げ、番号の左端は動かさない", () => {
    for (const style of [narrow, office]) {
      const [p] = withNumberRoom(numbered(3), style);
      const { marL, indent } = paragraphIndent(p, style.levelSpacing);
      expect(-indent).toBeGreaterThan(style.fontSize * 1.2);
      expect(marL + indent).toBeCloseTo(0, 6);
      expect(indentAttrs(p, style.levelSpacing)).toBe(` marL="${Math.round(marL * 12700)}" indent="${Math.round(indent * 12700)}"`);
    }
  });

  it("2 桁の番号がある枠では、1 桁の行も同じ左端にそろえる", () => {
    const ps = withNumberRoom(numbered(10), narrow);
    const at = ps.map((p) => paragraphIndent(p, narrow.levelSpacing).marL);
    expect(new Set(at).size).toBe(1);
    expect(at[0]).toBeGreaterThan(paragraphIndent(withNumberRoom(numbered(9), narrow)[0], narrow.levelSpacing).marL);
  });

  it("足りている字下げと、点の段落は変えない（テンプレートから受け継ぐ）", () => {
    const ps = numbered(3);
    expect(withNumberRoom(ps, wide)).toBe(ps);
    expect(indentAttrs(withNumberRoom([dot, ...ps], narrow)[0], narrow.levelSpacing)).toBe("");
  });
});

describe("2 列に組んだ番号", () => {
  const md = `# 手順\n\n${Array.from({ length: 12 }, (_, i) => `${i + 1}. 手順の${i + 1}番目を行い、次の人に渡して記録を残す`).join("\n")}\n`;
  const columns = `# 手順\n\n<!-- col -->\n1. あ\n2. い\n\n<!-- col -->\n1. う\n2. え\n`;
  const load = () => loadTemplate(readFileSync(resolve(__dirname, "../public/templates/slide/技術報告_スタンダード水色_TemplateOnly.pptx")));

  async function drawn(source: string) {
    const tpl = await load();
    const deck = parseMd(source);
    const slide = { ...deck.slides[0], layout: autoSelectLayout(deck.slides[0], 0, 1, buildCatalog(tpl)) };
    const layout = findSlideLayout(tpl, slide, slide.layout)!;
    const html = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={0} totalSlides={1} layout={layout} scale={96} exportMode />);
    const zip = await JSZip.loadAsync(await generatePptx({ ...deck, slides: [slide] }, tpl));
    return { numbers: [...html.matchAll(/>(\d+)\.<\/span>/g)].map((m) => Number(m[1])), xml: await zip.file("ppt/slides/slide1.xml")!.async("string") };
  }

  it("右の列は左の続きから数える（プレビューと PPTX）", async () => {
    const { numbers, xml } = await drawn(md);
    expect(numbers).toEqual(Array.from({ length: 12 }, (_, i) => i + 1));
    expect(xml.match(/<a:buAutoNum type="arabicPeriod" startAt="7"\/>/g)).toHaveLength(6);
    expect(xml.match(/<a:buAutoNum type="arabicPeriod"\/>/g)).toHaveLength(6);
  });

  it("書いた人が分けた列は、それぞれ 1 から数える", async () => {
    const { numbers, xml } = await drawn(columns);
    expect(numbers).toEqual([1, 2, 1, 2]);
    expect(xml).not.toContain("startAt");
  });

  it("続きの番号は、続きの項目すべてに同じ開始番号を書く", () => {
    const ps = numbered(2).map((p) => ({ ...p, startAt: 7 }));
    expect(orderedNumbers(ps)).toEqual([7, 8]);
    expect(paragraphToOoxml(ps[1])).toContain(`startAt="7"`);
  });
});
