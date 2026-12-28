/**
 * list-marker-style.test.tsx — 箇条書きの段ごとの記号・色・太さを、プレビューがテンプレートどおりに描く。
 * PPTX は PowerPoint がテンプレートから受け継ぐので、ここで固定するのは「プレビューが同じものを読む」こと。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { loadTemplate, findLayout } from "../src/engine/template-loader";
import { parseMd } from "../src/engine/md-parser";
import { paragraphToOoxml } from "../src/engine/md-to-ooxml";
import { paragraphIndent, parseLevelSpacing } from "../src/engine/list-indent";
import { autoNumber, markGlyph, markSize, markerTexts, parseLevelMarks } from "../src/engine/list-marker-style";
import type { Paragraph } from "../src/engine/slide-schema";

const THEME = { accent1: "1F5C8B", tx1: "111111" };
const run = (color: string, attrs = "") => `<a:defRPr${attrs}><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:defRPr>`;
const wing = (c: string) => `<a:buFont typeface="Wingdings" charset="2"/><a:buChar char="${c}"/>`;
const STYLES =
  `<a:lvl1pPr marL="271463" indent="-271463"><a:buClr><a:srgbClr val="1F5C8B"/></a:buClr><a:buSzPct val="80000"/>${wing("n")}${run("222222", ' sz="2000" b="1"')}</a:lvl1pPr>` +
  `<a:lvl2pPr marL="538163" indent="-266700">${wing("Ø")}${run("333333", ' sz="1800"')}</a:lvl2pPr>` +
  `<a:lvl3pPr marL="804863" indent="-266700"><a:buChar char="–"/>${run("AA0000", ' sz="1600"')}</a:lvl3pPr>` +
  `<a:lvl4pPr marL="1071563" indent="0"><a:buNone/>${run("222222", ' sz="1400"')}</a:lvl4pPr>`;

/** 内蔵テンプレートの、本文の段の指定を `STYLES` に置き換えたもの。置き場所はマスターの bodyStyle か、マスターの本文の枠。 */
async function template(where: "bodyStyle" | "box") {
  const zip = await JSZip.loadAsync(readFileSync(resolve(__dirname, "../public/templates/slide/エグゼクティブ_Executive_TemplateOnly.pptx")));
  for (const name of Object.keys(zip.files).filter((n) => /slideLayouts\/slideLayout\d+\.xml$/.test(n))) {
    const xml = await zip.file(name)!.async("string");
    zip.file(name, xml.replace(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?<\/p:sp>/g, (sp) =>
      /<p:ph type="body" idx="1"\/>/.test(sp) ? sp.replace(/<a:lstStyle>[\s\S]*?<\/a:lstStyle>/, "<a:lstStyle/>") : sp));
  }
  const path = "ppt/slideMasters/slideMaster1.xml";
  const master = await zip.file(path)!.async("string");
  const box = `<p:sp><p:nvSpPr><p:cNvPr id="90" name="Body"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="9000000" cy="4000000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle>${STYLES}</a:lstStyle><a:p/></p:txBody></p:sp>`;
  zip.file(path, where === "bodyStyle"
    ? master.replace(/<p:bodyStyle>[\s\S]*?<\/p:bodyStyle>/, `<p:bodyStyle>${STYLES}</p:bodyStyle>`)
    : master.replace("</p:spTree>", `${box}</p:spTree>`));
  return loadTemplate(await zip.generateAsync({ type: "uint8array" }));
}

describe.each(["bodyStyle", "box"] as const)("段の指定がマスターの %s にあるテンプレート", (where) => {
  it("プレビューは段ごとの記号・色・太さ・大きさ・下げ幅で描く", async () => {
    const tpl = await template(where);
    const layout = findLayout(tpl, "Content.1Body.Single")!;
    const slide = parseMd("# 題\n\n- 一\n  - 二\n    - 三\n      - 四").slides[0];
    const html = renderToStaticMarkup(
      <SlideCard slide={slide} slideIndex={0} totalSlides={1} layout={layout} masterBgColor="FFFFFF" scale={72} exportMode />,
    );
    const line = (word: string) => html.match(new RegExp(`<div style="([^"]*)">((?:(?!<div)[\\s\\S])*?)<span>${word}</span>`))!;
    const [one, two, three, four] = ["一", "二", "三", "四"].map(line);
    expect([one, two, three, four].map((m) => m[2].replace(/<[^>]+>/g, ""))).toEqual(["■", "➢", "–", ""]);
    expect(one[2]).toContain("color:#1F5C8B");
    expect(one[2]).toContain("font-size:0.56em"); // 指定の 80% × 全角の ■ と Wingdings の差;
    expect(two[2]).not.toContain("color:"); // 記号の色も段ごと。lvl1 の色は使わない
    expect(two[1]).toContain("color:#333333");
    expect(two[1]).toContain("font-weight:normal"); // lvl1 だけ太字
    expect(two[1]).toContain("font-size:18px");
    expect(three[1]).toContain("color:#AA0000");
    expect(four[1]).toContain("padding-left:84.375"); // 1071563 EMU
    // 記号の色が、本文の色として読まれない
    expect(layout.placeholders.find((p) => p.idx === "1")!.style.fontColor).toBe("222222");
  });
});

describe("記号の読み取り", () => {
  it("記号・書体・色・大きさを、同じ段の中で別々に受け継ぐ", () => {
    const base = parseLevelMarks(STYLES, THEME);
    const own = parseLevelMarks(`<a:lvl1pPr><a:buClr><a:schemeClr val="tx1"/></a:buClr></a:lvl1pPr><a:lvl2pPr><a:buNone/></a:lvl2pPr><a:lvl3pPr><a:buClrTx/><a:buAutoNum type="alphaUcPeriod"/></a:lvl3pPr>`, THEME, base);
    expect(own[0]).toMatchObject({ char: "n", font: "Wingdings", color: "111111", size: { em: 0.8 } });
    expect(markGlyph(own[1])).toBe("");
    expect(own[2]).toMatchObject({ char: "", auto: "alphaUcPeriod", textColor: "AA0000" });
  });

  it("記号用の書体は同じ形の文字に読み替え、表に無い文字は点にする", () => {
    expect(markGlyph({ char: "§", font: "Wingdings" })).toBe("▪");
    expect(markGlyph({ char: "\uf0fc", font: "Wingdings" })).toBe("✓"); // U+F000 台で書かれた同じ文字
    expect(markGlyph({ char: "z", font: "Wingdings 2" })).toBe("•");
    expect(markGlyph({ char: "n", font: "Arial" })).toBe("n");
    expect(markGlyph(parseLevelMarks(`<a:lvl1pPr><a:buChar char="&gt;"/></a:lvl1pPr>`, {})[0])).toBe(">");
  });

  it("記号の大きさ: 割合とポイントの指定を読み、全角の文字に読み替えたときだけ小さくする", () => {
    const sized = (bu: string) => markSize(parseLevelMarks(`<a:lvl1pPr>${bu}</a:lvl1pPr>`, {})[0]);
    expect(sized(`<a:buSzPts val="1200"/><a:buChar char="–"/>`)).toEqual({ pt: 12 });
    expect(sized(`<a:buSzPct val="80%"/><a:buChar char="■"/>`)).toEqual({ em: 0.8 }); // 本文の書体の ■ は PowerPoint でも全角
    expect(sized(wing("l"))).toEqual({ em: 0.7 });
    expect(sized(wing("ü"))).toBeUndefined();
  });

  it("テンプレートが番号の段と決めた項目は、その形の番号で数える", () => {
    const marks = parseLevelMarks(`<a:lvl1pPr><a:buAutoNum type="circleNumDbPlain"/></a:lvl1pPr><a:lvl2pPr><a:buChar char="–"/></a:lvl2pPr>`, {});
    const b = (level?: number): Paragraph => ({ bullet: true, segments: [{ text: "x" }], ...(level ? { level } : {}) });
    expect(markerTexts([b(), b(1), b(), { segments: [{ text: "文" }] }, b()], marks, "")).toEqual(["①", "–", "②", "", "①"]);
    expect([autoNumber(2, "alphaLcParenR"), autoNumber(4, "romanUcPeriod"), autoNumber(3, "arabicParenBoth"), autoNumber(12)]).toEqual(["b)", "IV.", "(3)", "12."]);
  });
});

describe("記号なしの段に置いた番号", () => {
  const levels = parseLevelSpacing(`<a:lvl1pPr marL="0" indent="0"/><a:lvl2pPr marL="342900" indent="-342900"/>`);
  const item = (ordered: boolean, level?: number): Paragraph => ({ bullet: true, segments: [{ text: "x" }], ...(ordered ? { ordered } : {}), ...(level ? { level } : {}) });

  it("1 つ下の段の文字より右には出ない（段が逆に見えない）", () => {
    const narrow = parseLevelSpacing(`<a:lvl1pPr marL="0" indent="0"/><a:lvl2pPr marL="266700" indent="-266700"/>`);
    expect(paragraphIndent(item(true), narrow)).toEqual({ marL: 21, indent: -21 });
    const tooNarrow = parseLevelSpacing(`<a:lvl1pPr marL="0" indent="0"/><a:lvl2pPr marL="9525" indent="0"/>`);
    expect(paragraphIndent(item(true), tooNarrow)).toEqual({ marL: 27, indent: -27 });
  });
  it("番号の幅を空けて書き出し、プレビューも同じ値を使う", () => {
    expect(paragraphIndent(item(true), levels)).toEqual({ marL: 27, indent: -27 });
    expect(paragraphToOoxml(item(true), undefined, undefined, levels)).toContain(`marL="342900" indent="-342900"`);
  });
  it("番号でない項目と、吊り下げのある段は、テンプレートのまま", () => {
    expect(paragraphToOoxml(item(false), undefined, undefined, levels)).not.toContain("marL");
    expect(paragraphToOoxml(item(true, 1), undefined, undefined, levels)).not.toContain("marL");
  });
});
