/**
 * template-stacking-1163.test.tsx — #1163: テンプレートの飾りを、書かれた順（＝重なり順）で描く。画像で塗った図形、
 * 大きさや点を式で書いた自由な形、自由な形のグラデーション、影も、プレビューと HTML / PDF / PNG に出す。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderDeckToHtml } from "../src/components/deck-html-export";
import { loadTemplate, type LayoutInfo } from "../src/engine/template-loader";
import { parseMd } from "../src/engine/md-parser";
import { gradFillCss } from "../src/engine/ooxml-fill";
import { customPath, presetPath } from "../src/engine/shape-path";
import { guideValues } from "../src/engine/ooxml-guides";
import { parseColorRef, resolveColor } from "../src/engine/ooxml-resolve";
import { drawnShapes } from "../src/engine/shape-walk";

const BASE = readFileSync(resolve(__dirname, "fixtures/templates/Twin_Bunka93897601_TemplateOnly.pptx"));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const E = (inch: number) => Math.round(inch * 914400);
const box = (attrs = "") => `<a:xfrm${attrs}><a:off x="${E(1)}" y="${E(1)}"/><a:ext cx="${E(4)}" cy="${E(2)}"/></a:xfrm>`;
const NV = `<p:cNvPr id="901" name="S"/>`;
const RECT = `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`;
const solid = (c: string) => `<a:solidFill><a:srgbClr val="${c}"/></a:solidFill>`;
const sp = (look: string, { geom = RECT, attrs = "", text = "", style = "" } = {}) =>
  `<p:sp><p:nvSpPr>${NV}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${box(attrs)}${geom}${look}</p:spPr>${style}` +
  (text ? `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>${text}</a:t></a:r></a:p></p:txBody>` : "") + `</p:sp>`;
const pic = (geom = RECT) => `<p:pic><p:nvPicPr>${NV}<p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdPic"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>${box()}${geom}</p:spPr></p:pic>`;
const blip = (inner = "<a:stretch><a:fillRect/></a:stretch>") => `<a:blipFill><a:blip r:embed="rIdPic"/>${inner}</a:blipFill>`;
const cust = (path: string, guides = "") => `<a:custGeom><a:avLst/><a:gdLst>${guides}</a:gdLst><a:pathLst>${path}</a:pathLst></a:custGeom>`;
const TRI = `<a:moveTo><a:pt x="0" y="0"/></a:moveTo><a:lnTo><a:pt x="${E(4)}" y="${E(2)}"/></a:lnTo><a:lnTo><a:pt x="0" y="${E(2)}"/></a:lnTo><a:close/>`;

async function withShapes(shapes: string, theme?: (xml: string) => string): Promise<{ layout: LayoutInfo; html: string }> {
  const zip = await JSZip.loadAsync(BASE);
  zip.file("ppt/media/p.png", PNG);
  if (theme) zip.file("ppt/theme/theme1.xml", theme(await zip.file("ppt/theme/theme1.xml")!.async("string")));
  for (const name of Object.keys(zip.files).filter((f) => /slideLayouts\/slideLayout\d+\.xml$/.test(f))) {
    zip.file(name, (await zip.file(name)!.async("string")).replace("</p:spTree>", `${shapes}</p:spTree>`));
    const rels = `${name.replace("slideLayouts/", "slideLayouts/_rels/")}.rels`;
    zip.file(rels, (await zip.file(rels)!.async("string")).replace("</Relationships>", `<Relationship Id="rIdPic" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/p.png"/></Relationships>`));
  }
  const tpl = await loadTemplate(await zip.generateAsync({ type: "uint8array" }));
  return { layout: tpl.layouts[0], html: await renderDeckToHtml(parseMd("# 題\n\n- 項目"), tpl, {}) };
}
const inOrder = (html: string, ...marks: RegExp[]) => {
  const at = marks.map((m) => html.search(m));
  expect(at.every((i) => i >= 0)).toBe(true);
  expect(at).toEqual([...at].sort((a, b) => a - b));
};

describe("#1163 重なり順", () => {
  const PICTURE = /<img src="data:image\/png/;

  it("画像の後に書いた図形は、画像の上に描く。前に書いた図形は下のまま", async () => {
    inOrder((await withShapes(sp(solid("111AAA")) + pic() + sp(solid("222BBB")))).html, /#111AAA/i, PICTURE, /#222BBB/i);
  });

  it("グループの中身は、グループが書かれた位置に描く", async () => {
    const grp = `<p:grpSp><p:nvGrpSpPr/><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="100" cy="100"/><a:chOff x="0" y="0"/><a:chExt cx="100" cy="100"/></a:xfrm></p:grpSpPr>${sp(solid("333CCC"))}</p:grpSp>`;
    inOrder((await withShapes(sp(solid("111AAA")) + grp + sp(solid("222BBB")))).html, /#111AAA/i, /#333CCC/i, /#222BBB/i);
  });

  it("図形の文字は自分の塗りの上、後に書いた図形の下", async () => {
    inOrder((await withShapes(sp(solid("111AAA"), { text: "LABEL-1163" }) + sp(solid("222BBB")))).html, /#111AAA/i, /LABEL-1163/, /#222BBB/i);
  });

  it("グループの塗りを使う図形（grpFill）は、その色で描く", () => {
    const grp = `<p:grpSp><p:nvGrpSpPr/><p:grpSpPr>${solid("ABCDEF")}</p:grpSpPr>${sp("<a:grpFill/>")}</p:grpSp>`;
    expect(drawnShapes(grp)[0].xml).toContain(solid("ABCDEF"));
  });
});

describe("#1163 画像で塗った図形", () => {
  it("画像として描き、図形の形で切る", async () => {
    const { layout, html } = await withShapes(sp(blip(), { geom: cust(`<a:path>${TRI}</a:path>`) }));
    expect(layout.images.at(-1)).toMatchObject({ x: 1, y: 1, w: 4, h: 2, pathViewBox: `0 0 ${E(4)} ${E(2)}` });
    expect(html).toMatch(/clip-path:path\(/);
  });

  it("画像（p:pic）も、楕円や自由な形なら、その形で切る", async () => {
    expect((await withShapes(pic(`<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>`))).layout.images.at(-1)).toMatchObject({ prst: "ellipse" });
    expect((await withShapes(pic())).layout.images.at(-1)).not.toHaveProperty("prst");
  });

  it("枠からはみ出させた画像（fillRect が負）は、はみ出した分を切る", async () => {
    const { layout } = await withShapes(sp(blip(`<a:stretch><a:fillRect l="-50000" r="-50000"/></a:stretch>`)));
    expect(layout.images.at(-1)!.crop).toEqual({ l: 0.25, t: 0, r: 0.25, b: 0 });
  });

  it("タイル状の画像は、並べて塗る", async () => {
    const { layout, html } = await withShapes(sp(blip(`<a:tile tx="${E(1)}" ty="0" sx="50000" sy="50000" algn="tl"/>`)));
    expect(layout.images.at(-1)!.tile).toEqual({ x: 1, y: 0, w: 0.5 / 96, h: 0.5 / 96 });
    expect(html).toMatch(/background-repeat:repeat/);
  });
});

describe("#1163 図形と一緒に回さない写真", () => {
  it("回した図形の中でも水平に置く。rotWithShape=\"1\" なら一緒に回す", async () => {
    const of = async (attr: string) => withShapes(sp(blip().replace("<a:blipFill", `<a:blipFill${attr}`), { attrs: ` rot="5400000"` }));
    const upright = await of("");
    expect(upright.layout.images.at(-1)).toMatchObject({ rot: 90, level: true });
    expect(upright.html).toMatch(/rotate\(90deg\)[^>]*><div style="[^"]*rotate\(-90deg\)/);
    expect((await of(` rotWithShape="1"`)).layout.images.at(-1)).not.toHaveProperty("level");
  });
});

describe("#1163 色の名前", () => {
  it("prstClr と sysClr を読む", () => {
    expect(resolveColor(parseColorRef(`<a:prstClr val="black"><a:alpha val="40000"/></a:prstClr>`), { theme: {} })).toBe("000000");
    expect(resolveColor(parseColorRef(`<a:prstClr val="dkBlue"/>`), { theme: {} })).toBe("00008B");
    expect(resolveColor(parseColorRef(`<a:sysClr val="window" lastClr="FFFFFF"/>`), { theme: {} })).toBe("FFFFFF");
    expect(resolveColor(parseColorRef(`<a:prstClr val="noSuchColor"/>`), { theme: {} })).toBeUndefined();
  });
});

describe("#1163 自由な形", () => {
  const EXT = { cx: E(4), cy: E(2) };

  it("大きさを書いていない形は、図形の大きさの座標で読む（四角にしない）", () => {
    expect(customPath(cust(`<a:path>${TRI}</a:path>`), EXT)).toEqual({ path: `M0 0 L${E(4)} ${E(2)} L0 ${E(2)} Z`, viewBox: `0 0 ${E(4)} ${E(2)}` });
  });

  it("式の名前で書いた点を計算する", () => {
    const guides = `<a:gd name="f1" fmla="val 25000"/><a:gd name="x1" fmla="*/ w f1 100000"/><a:gd name="y1" fmla="+- b 0 x1"/>`;
    const path = `<a:path><a:moveTo><a:pt x="x1" y="t"/></a:moveTo><a:lnTo><a:pt x="r" y="y1"/></a:lnTo></a:path>`;
    expect(customPath(cust(path, guides), EXT)!.path).toBe(`M${E(1)} 0 L${E(4)} ${E(1)}`);
  });

  it("式の計算は ECMA-376 の定義どおり", () => {
    const g = guideValues([
      ["a", "pin 0 150 100"], ["b", "?: -1 3 4"], ["c", "+/ 6 4 5"], ["d", "mod 3 4 0"], ["e", "sqrt 81"],
      ["f", "sin 100 5400000"], ["g", "cos 100 cd2"], ["h", "at2 1 1"], ["i", "abs -7"], ["j", "max 2 a"], ["k", "min 2 a"],
    ], 200, 100);
    expect([..."abcdefghijk"].map((k) => Math.round(g(k)))).toEqual([100, 4, 2, 5, 9, 100, -100, 2700000, 7, 100, 2]);
    expect([g("hc"), g("ss"), g("wd4"), g("3cd4"), g("-12")]).toEqual([100, 100, 50, 16200000, -12]);
  });

  it("グラデーションは、最初の色の単色にせず、その形で塗る", async () => {
    const grad = `<a:gradFill><a:gsLst><a:gs pos="0"><a:srgbClr val="FF0000"/></a:gs><a:gs pos="100000"><a:srgbClr val="0000FF"/></a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>`;
    expect((await withShapes(sp(grad, { geom: cust(`<a:path>${TRI}</a:path>`) }))).html)
      .toMatch(/clip-path:path\([^)]*\);background-image:linear-gradient\(90deg, #FF0000 0%, #0000FF 100%\)/);
  });

  it("2 つの角だけ丸い四角は、面のまま角を丸める。輪と額縁は中を抜く", async () => {
    const { layout, html } = await withShapes(sp(solid("111AAA"), { geom: `<a:prstGeom prst="round2SameRect"><a:avLst><a:gd name="adj1" fmla="val 25000"/><a:gd name="adj2" fmla="val 0"/></a:avLst></a:prstGeom>` }));
    expect(layout.decorations.at(-1)).toMatchObject({ corners: [0.5, 0.5, 0, 0] });
    expect(layout.decorations.at(-1)).not.toHaveProperty("path");
    expect(html).toMatch(/border-radius:[\d.]+px [\d.]+px 0px 0px/);
    for (const prst of ["donut", "frame"]) expect(presetPath(`<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>`, EXT)!.path.match(/M/g)).toHaveLength(2);
  });
});

describe("#1163 透けていくグラデーション", () => {
  const grad = (a: string, b: string) => gradFillCss(`<a:gradFill><a:gsLst><a:gs pos="0">${a}</a:gs><a:gs pos="100000">${b}</a:gs></a:gsLst><a:lin ang="0"/></a:gradFill>`, {})!.css;
  const clr = (c: string, alpha?: number) => `<a:srgbClr val="${c}">${alpha === undefined ? "" : `<a:alpha val="${alpha}"/>`}</a:srgbClr>`;

  it("色も透明度も変わるなら、透明な側の色も混ざる（CSS は透明な側の色を混ぜない）", () => {
    expect(grad(clr("0000FF", 0), clr("000000"))).toContain("#00008080 50%");
  });

  it("色か透明度の片方だけが変わるなら、点は増やさない", () => {
    expect(grad(clr("0000FF"), clr("000000"))).toBe("linear-gradient(90deg, #0000FF 0%, #000000 100%)");
    expect(grad(clr("0000FF", 0), clr("0000FF"))).toBe("linear-gradient(90deg, #0000FF00 0%, #0000FF 100%)");
  });
});

describe("#1163 影", () => {
  const SHADOW = `<a:effectLst><a:outerShdw blurRad="${E(0.1)}" dist="${E(0.2)}" dir="5400000"><a:srgbClr val="000000"><a:alpha val="40000"/></a:srgbClr></a:outerShdw></a:effectLst>`;

  it("図形の影を描く。影の色は塗りの色にならない", async () => {
    const { layout, html } = await withShapes(sp(solid("111AAA") + SHADOW));
    expect(layout.decorations.at(-1)).toMatchObject({ color: "111AAA", shadow: { x: 0, y: 0.2, blur: 0.1, color: "00000066" } });
    expect(layout.decorations.at(-1)).not.toHaveProperty("alpha");
    expect(html).toMatch(/filter:drop-shadow\(0px [\d.]+px [\d.]+px #00000066\)/);
  });

  it("回した図形の影は一緒に回り、rotWithShape=\"0\" なら回らない", async () => {
    const at = async (xml: string) => (await withShapes(sp(solid("111AAA") + xml, { attrs: ` rot="5400000"` }))).layout.decorations.at(-1)!.shadow!;
    expect(await at(SHADOW)).toMatchObject({ x: -0.2, y: 0 });
    expect(await at(SHADOW.replace("dir=", `rotWithShape="0" dir=`))).toMatchObject({ x: 0, y: 0.2 });
  });

  it("影をテーマに任せた図形（effectRef）も描き、自分で「無し」と書いた図形には付けない", async () => {
    const style = `<p:style><a:lnRef idx="0"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="0"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="1"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"/></p:style>`;
    const theme = (xml: string) => xml.replace(/<a:effectStyleLst>[\s\S]*?<\/a:effectStyleLst>/, `<a:effectStyleLst><a:effectStyle>${SHADOW}</a:effectStyle></a:effectStyleLst>`);
    const shadowOf = async (own: string) => (await withShapes(sp(solid("111AAA") + own, { style }), theme)).layout.decorations.at(-1)!.shadow;
    expect(await shadowOf("")).toMatchObject({ y: 0.2 });
    expect(await shadowOf("<a:effectLst/>")).toBeUndefined();
  });
});
