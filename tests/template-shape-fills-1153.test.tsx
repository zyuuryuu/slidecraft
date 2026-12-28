/**
 * template-shape-fills-1153.test.tsx — #1153: 塗りと線をテーマのスタイル（<p:style>）に任せた図形を落とさず、枠線だけの
 * 図形は後ろを透かし、透明度と画像の切り抜きもプレビューに出す。自分で塗りを持つ図形の読み取り値は変わらない。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderDeckToHtml } from "../src/components/deck-html-export";
import { loadTemplate, type DecoRect, type LayoutInfo } from "../src/engine/template-loader";
import { parseMd } from "../src/engine/md-parser";
import { figureBackdrop } from "../src/engine/figure-backdrop";
import { themeShapeStyles, withThemeStyle } from "../src/engine/shape-style";
import { pictureCrop } from "../src/engine/ooxml-fill";

const BASE = readFileSync(resolve(__dirname, "fixtures/templates/Twin_Bunka93897601_TemplateOnly.pptx"));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const E = (inch: number) => Math.round(inch * 914400);
const XFRM = `<a:xfrm><a:off x="${E(1)}" y="${E(1)}"/><a:ext cx="${E(4)}" cy="${E(2)}"/></a:xfrm>`;
const solid = (c: string, inner = "") => `<a:solidFill><a:srgbClr val="${c}">${inner}</a:srgbClr></a:solidFill>`;
const styleOf = (fill: number, line: number) =>
  `<p:style><a:lnRef idx="${line}"><a:srgbClr val="00FF00"/></a:lnRef><a:fillRef idx="${fill}"><a:srgbClr val="AB12CD"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:srgbClr val="FEDCBA"/></a:fontRef></p:style>`;
const sp = (look: string, style = "", text = "", prst = "rect") =>
  `<p:sp><p:nvSpPr><p:cNvPr id="901" name="S"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${XFRM}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${look}</p:spPr>${style}` +
  (text ? `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>${text}</a:t></a:r></a:p></p:txBody>` : "") + `</p:sp>`;
const NO_LINE = "<a:ln><a:noFill/></a:ln>";

async function withShapes(shapes: string): Promise<{ layout: LayoutInfo; deco?: DecoRect; added: number; html: string }> {
  const zip = await JSZip.loadAsync(BASE);
  const before = (await loadTemplate(BASE)).layouts[0].decorations.length;
  zip.file("ppt/media/p.png", PNG);
  for (const name of Object.keys(zip.files).filter((f) => /slideLayouts\/slideLayout\d+\.xml$/.test(f))) {
    zip.file(name, (await zip.file(name)!.async("string")).replace("</p:spTree>", `${shapes}</p:spTree>`));
    const rels = `${name.replace("slideLayouts/", "slideLayouts/_rels/")}.rels`;
    zip.file(rels, (await zip.file(rels)!.async("string")).replace("</Relationships>", `<Relationship Id="rIdPic" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/p.png"/></Relationships>`));
  }
  const tpl = await loadTemplate(await zip.generateAsync({ type: "uint8array" }));
  const layout = tpl.layouts[0];
  return { layout, deco: layout.decorations.at(-1), added: layout.decorations.length - before, html: await renderDeckToHtml(parseMd("# 題\n\n- 項目"), tpl, {}) };
}

describe("#1153 テーマのスタイルで決まる塗りと線", () => {
  it("塗りも線も書いていない図形は、参照先の塗りと線で描く", async () => {
    const { deco, added, html } = await withShapes(sp("", styleOf(1, 1)));
    expect(added).toBe(1);
    expect(deco).toMatchObject({ x: 1, y: 1, w: 4, h: 2, color: "AB12CD" });
    expect(deco!.border).toBeDefined();
    expect(html).toMatch(/background-color:#AB12CD/i);
  });

  it("idx 0 は塗り無し・線無しなので描かない", async () => {
    expect((await withShapes(sp("", styleOf(0, 0)))).added).toBe(0);
  });

  it("図形が自分で書いた塗りと「無し」は、スタイルより優先する", async () => {
    expect((await withShapes(sp(solid("123456") + NO_LINE, styleOf(1, 1)))).deco).toEqual((await withShapes(sp(solid("123456") + NO_LINE))).deco);
    expect((await withShapes(sp(`<a:noFill/>${NO_LINE}`, styleOf(1, 1)))).added).toBe(0);
  });

  it("線の太さだけを書いた図形は、色をテーマから取り、太さは自分のものを使う", async () => {
    const { deco } = await withShapes(sp(`${solid("123456")}<a:ln w="38100"/>`, styleOf(1, 1)));
    expect(deco).toMatchObject({ color: "123456", border: "00FF00" });
    expect(deco!.borderWidth).toBeCloseTo(38100 / 914400, 6);
  });

  it("テーマの塗りの色の変化は、参照の色の変化の後に続ける", () => {
    const styles = themeShapeStyles(`<a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:gradFill><a:gsLst><a:gs pos="0"><a:schemeClr val="phClr"><a:tint val="50000"/></a:schemeClr></a:gs><a:gs pos="100000"><a:schemeClr val="phClr"/></a:gs></a:gsLst></a:gradFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>`);
    expect([styles.fills.length, styles.lines.length]).toEqual([2, 1]);
    const shape = `<p:sp><p:spPr></p:spPr><p:style><a:lnRef idx="0"/><a:fillRef idx="2"><a:schemeClr val="accent2"><a:shade val="80000"/></a:schemeClr></a:fillRef></p:style></p:sp>`;
    const out = withThemeStyle("<p:spPr></p:spPr>", shape, styles);
    expect(out).toContain(`<a:schemeClr val="accent2"><a:shade val="80000"/><a:tint val="50000"/></a:schemeClr>`);
    expect(out).toContain(`<a:schemeClr val="accent2"><a:shade val="80000"/></a:schemeClr>`);
    expect(out).not.toContain("<a:ln");
  });

  it("色を書いていない文字は、スタイルの文字の色になる（線や塗りの色を拾わない）", async () => {
    const { layout } = await withShapes(sp("", styleOf(1, 1), "LABEL"));
    expect(layout.staticTexts.find((t) => t.text === "LABEL")!.style.fontColor).toBe("FEDCBA");
  });
});

describe("#1153 後ろが見える図形", () => {
  const page = { masterBgColor: "FFFFFF" };
  const box = { x: 1.5, y: 1.2, w: 2, h: 1.5 };

  it("枠線だけの図形は塗らない。図の背景の面にも数えない", async () => {
    const { deco, html } = await withShapes(sp(`<a:noFill/><a:ln w="12700">${solid("C0FFEE")}</a:ln>`));
    expect(deco).toMatchObject({ hollow: true, border: "C0FFEE" });
    expect(html).toMatch(/style="[^"]*border:[^"]*#C0FFEE/i);
    expect(html).not.toMatch(/style="[^"]*background-color:#FFFFFF;border:[^"]*#C0FFEE/i);
    expect(figureBackdrop({ masterBgColor: "102030" }, { decorations: [deco!] }, box)).toBe("#102030");
  });

  it("透明度を色に付けて描く。半分より透けた面は、図の背景に数えない", async () => {
    const { deco, html } = await withShapes(sp(solid("ABCDEF", `<a:alpha val="20000"/>`) + NO_LINE));
    expect(deco!.alpha).toBe(0.2);
    expect(html).toMatch(/background-color:#ABCDEF33/i);
    expect(figureBackdrop(page, { decorations: [deco!] }, box)).toBe("#FFFFFF");
    expect(figureBackdrop(page, { decorations: [{ ...deco!, alpha: 0.8 }] }, box)).toBe("#ABCDEF");
  });

  it("グラデーションは停止色ごとの透明度を持つ", async () => {
    const stop = (pos: number, a: number) => `<a:gs pos="${pos}"><a:srgbClr val="112233"><a:alpha val="${a}"/></a:srgbClr></a:gs>`;
    const { deco } = await withShapes(sp(`<a:gradFill><a:gsLst>${stop(0, 0)}${stop(100000, 100000)}</a:gsLst><a:lin ang="0"/></a:gradFill>${NO_LINE}`));
    expect(deco).toMatchObject({ gradient: "linear-gradient(90deg, #11223300 0%, #112233 100%)", color: "112233", alpha: 0.5 });
  });
});

describe("#1153 画像の切り抜き", () => {
  const pic = (src: string, fx = "") => `<p:pic><p:nvPicPr><p:cNvPr id="903" name="P"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdPic">${fx}</a:blip>${src}<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${XFRM}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;

  it("切り抜いた残りだけを枠いっぱいに描く", async () => {
    const { layout, html } = await withShapes(pic(`<a:srcRect l="25000" t="50000" r="25000"/>`));
    expect(layout.images.at(-1)!.crop).toEqual({ l: 0.25, t: 0.5, r: 0.25, b: 0 });
    expect(html).toMatch(/data-crop=""[^>]*overflow:hidden[^>]*><img[^>]*left:-50%;top:-100%;width:200%;height:200%/);
  });

  it("切り抜きの無い画像は今までどおり。透明度は画像全体に掛ける", async () => {
    const { layout } = await withShapes(pic("<a:srcRect/>") + pic("", `<a:alphaModFix amt="30000"/>`));
    const [plain, faint] = layout.images.slice(-2);
    expect(Object.keys(plain).sort()).toEqual(["h", "src", "w", "x", "y", "z"]);
    expect(faint.alpha).toBe(0.3);
    expect(pictureCrop(`<a:srcRect l="60000" r="40000"/>`)).toBeUndefined(); // 何も残らない指定は無視する
  });
});
