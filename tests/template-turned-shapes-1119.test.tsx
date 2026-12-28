/**
 * template-turned-shapes-1119.test.tsx — #1119: テンプレートの飾りの斜めの線は線として、回転・反転した図形・画像・固定の
 * 文字はその向きで、プレビュー（書き出す HTML と同じ描画）に出る。回転の無いものと水平・垂直の線は今までどおり。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderDeckToHtml } from "../src/components/deck-html-export";
import { loadTemplate, type DecoRect, type LayoutInfo, type TemplateData } from "../src/engine/template-loader";
import { parseMd } from "../src/engine/md-parser";
import { figureBackdrop } from "../src/engine/figure-backdrop";
import { decoHolds, decoOverlap } from "../src/engine/deco-line";
import { composeXf, parseGroupXf, placeShape, rotatePoint, IDENTITY_XF } from "../src/engine/ooxml-geom";
import { textAngle } from "../src/engine/static-text";

const BASE = readFileSync(resolve(__dirname, "fixtures/templates/Twin_Bunka93897601_TemplateOnly.pptx"));
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const E = (inch: number) => Math.round(inch * 914400);
const deg = (d: number) => `rot="${d * 60000}"`;
const xfrm = (x: number, y: number, w: number, h: number, attrs = "") => `<a:xfrm ${attrs}><a:off x="${E(x)}" y="${E(y)}"/><a:ext cx="${E(w)}" cy="${E(h)}"/></a:xfrm>`;
const RED = `<a:solidFill><a:srgbClr val="FF0000"/></a:solidFill>`;
const cxn = (x: string, ends = "", ln = `w="38100"`) =>
  `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="901" name="L"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${x}<a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln ${ln}>${RED}${ends}</a:ln></p:spPr></p:cxnSp>`;
const sp = (x: string, prst = "rect", text = "", bodyPr = "", line = "<a:ln><a:noFill/></a:ln>", fill = RED) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="902" name="S"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${x}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${fill}${line}</p:spPr>` +
  (text ? `<p:txBody><a:bodyPr ${bodyPr}/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US" sz="1600"/><a:t>${text}</a:t></a:r></a:p></p:txBody>` : "") + `</p:sp>`;
const pic = (x: string) => `<p:pic><p:nvPicPr><p:cNvPr id="903" name="P"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdPic"/></p:blipFill><p:spPr>${x}</p:spPr></p:pic>`;
/** A group at (x, y), whose children are placed from (0, 0) at the same scale. */
const grp = (x: number, y: number, w: number, h: number, attrs: string, kids: string) =>
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="904" name="G"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm ${attrs}><a:off x="${E(x)}" y="${E(y)}"/><a:ext cx="${E(w)}" cy="${E(h)}"/><a:chOff x="0" y="0"/><a:chExt cx="${E(w)}" cy="${E(h)}"/></a:xfrm></p:grpSpPr>${kids}</p:grpSp>`;

/** The bare template with `shapes` added to every layout. */
async function withShapes(shapes: string): Promise<{ tpl: TemplateData; layout: LayoutInfo; html: () => Promise<string> }> {
  const zip = await JSZip.loadAsync(BASE);
  zip.file("ppt/media/turned.png", PNG);
  for (const name of Object.keys(zip.files).filter((f) => /slideLayouts\/slideLayout\d+\.xml$/.test(f))) {
    zip.file(name, (await zip.file(name)!.async("string")).replace("</p:spTree>", `${shapes}</p:spTree>`));
    const rels = `${name.replace("slideLayouts/", "slideLayouts/_rels/")}.rels`;
    zip.file(rels, (await zip.file(rels)!.async("string")).replace("</Relationships>", `<Relationship Id="rIdPic" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/turned.png"/></Relationships>`));
  }
  const tpl = await loadTemplate(await zip.generateAsync({ type: "uint8array" }));
  return { tpl, layout: tpl.layouts[0], html: () => renderDeckToHtml(parseMd("# 題\n\n- 項目"), tpl, {}) };
}
const last = (ds: DecoRect[]) => ds[ds.length - 1];

describe("#1119 斜めの線", () => {
  it("囲む範囲の四角ではなく、端から端までの線として読み、描く", async () => {
    const { layout, html } = await withShapes(cxn(xfrm(1, 1, 4, 2)));
    const d = last(layout.decorations);
    expect(d).toEqual({ x: 1, y: 1, w: 4, h: 2, color: "FF0000", z: expect.any(Number), line: { x1: 0, y1: 0, x2: 4, y2: 2, width: 38100 / 914400 } });
    const out = await html();
    expect(out).toMatch(/<line x1="0" y1="0" x2="4" y2="2" stroke="#FF0000"/);
    expect(out).not.toMatch(/background-color:\s*#FF0000/i);
  });

  it("flipH / flipV で向きが変わり、両方なら元の対角線（始点と終点が入れ替わる）", async () => {
    const ends = async (attrs: string) => { const { x1, y1, x2, y2 } = last((await withShapes(cxn(xfrm(1, 1, 4, 2, attrs)))).layout.decorations).line!; return [x1, y1, x2, y2]; };
    expect(await ends(`flipH="1"`)).toEqual([4, 0, 0, 2]);
    expect(await ends(`flipV="1"`)).toEqual([0, 2, 4, 0]);
    expect(await ends(`flipH="1" flipV="1"`)).toEqual([4, 2, 0, 0]);
  });

  it("破線・端の丸み・矢じりを読む。三角の矢じりの分だけ線を短くする", async () => {
    const { layout, html } = await withShapes(cxn(xfrm(1, 1, 3, 4), `<a:prstDash val="dash"/><a:headEnd type="arrow"/><a:tailEnd type="triangle"/>`, `w="91440" cap="rnd"`));
    const l = last(layout.decorations).line!;
    expect(l.dash!.map((v) => +v.toFixed(4))).toEqual([0.4, 0.3]);
    expect(l.cap).toBe("round");
    expect(l.heads!.map((h) => !!h.open)).toEqual([true, false]);
    expect(l.heads![1].path).toMatch(/^M3 4 L/); // 先は線の終点
    expect([l.x1, l.y1]).toEqual([0, 0]);
    expect(Math.hypot(3 - l.x2, 4 - l.y2)).toBeCloseTo(0.27, 6); // 長さ 3 × 太さ 0.1 の 9 割
    expect(await html()).toMatch(/stroke-dasharray="0\.4/);
  });

  it("四角と同じ書き方（p:sp）の斜めの線も線になる", async () => {
    const { layout } = await withShapes(sp(xfrm(1, 1, 4, 2), "line", "", "", `<a:ln w="12700">${RED}</a:ln>`, ""));
    expect(last(layout.decorations).line).toMatchObject({ x2: 4, y2: 2 });
  });

  it("水平・垂直の線は今までどおり細い四角。90 度回した水平線は垂直の四角", async () => {
    const of = async (x: string) => last((await withShapes(cxn(x))).layout.decorations);
    const thick = 38100 / 914400;
    expect(await of(xfrm(1, 1, 4, 0))).toEqual({ x: 1, y: 1, w: 4, h: thick, color: "FF0000", z: expect.any(Number) });
    expect(await of(xfrm(1, 1, 0, 4, `flipV="1"`))).toEqual({ x: 1, y: 1, w: thick, h: 4, color: "FF0000", z: expect.any(Number) });
    const turned = await of(xfrm(1, 3, 4, 0, deg(90)));
    expect(turned.line).toBeUndefined();
    expect([turned.x, turned.y, turned.w, turned.h].map((v) => +v.toFixed(6))).toEqual([3, 1, +thick.toFixed(6), 4]);
  });
});

describe("#1119 回転と反転", () => {
  it("回した四角は、元の枠と角度で読み、中心を軸に回して描く", async () => {
    const { layout, html } = await withShapes(sp(xfrm(1, 1, 2, 1, deg(45))));
    expect(last(layout.decorations)).toMatchObject({ x: 1, y: 1, w: 2, h: 1, rot: 45 });
    expect(await html()).toContain("transform:rotate(45deg)");
  });

  it("図形自身の反転は、反転してから回す順で描く", async () => {
    const { layout, html } = await withShapes(sp(xfrm(1, 1, 2, 1, `flipH="1" ${deg(20)}`), "rightArrow"));
    expect(last(layout.decorations)).toMatchObject({ rot: 20, flipH: true });
    expect(await html()).toContain("transform:rotate(20deg) scaleX(-1)");
  });

  it("回転も反転も無い図形には、新しい項目が付かない", async () => {
    const d = last((await withShapes(sp(xfrm(1, 1, 2, 1)))).layout.decorations);
    expect(Object.keys(d).filter((k) => ["rot", "flipH", "flipV", "line"].includes(k))).toEqual([]);
  });

  it("回したグループの中の図形は、グループの中心を軸に動き、角度が足される", async () => {
    const { layout } = await withShapes(grp(2, 2, 4, 2, deg(90), sp(xfrm(0, 0, 1, 1, deg(10)))));
    const d = last(layout.decorations);
    // グループの中心 (4, 3)。左上の図形の中心 (2.5, 2.5) は 90 度回って (4.5, 1.5) へ。
    expect([d.x + d.w / 2, d.y + d.h / 2].map((v) => +v.toFixed(4))).toEqual([4.5, 1.5]);
    expect(d.rot).toBe(100);
  });

  it("画像も、自身とグループの回転・反転どおりに描く", async () => {
    const { layout, html } = await withShapes(pic(xfrm(1, 1, 2, 1, deg(30))) + grp(2, 2, 4, 2, `flipH="1"`, pic(xfrm(0, 0, 1, 1, deg(30)))));
    const [own, grouped] = layout.images.slice(-2);
    expect(own).toMatchObject({ x: 1, y: 1, w: 2, h: 1, rot: 30 });
    expect(grouped).toMatchObject({ x: 5, y: 2, w: 1, h: 1, rot: 330, flipH: true }); // 鏡に映すと逆回り
    expect(await html()).toContain("transform:rotate(330deg) scaleX(-1)");
  });

  it("固定の文字は図形と一緒に回り、左右の反転では裏返らない", async () => {
    const { layout, html } = await withShapes(sp(xfrm(1, 1, 2, 1, deg(270)), "rect", "SIDE") + sp(xfrm(4, 1, 2, 1, `flipH="1"`), "rect", "MIRROR"));
    const by = (t: string) => layout.staticTexts.find((s) => s.text === t)!;
    expect(by("SIDE").rot).toBe(270);
    expect(by("MIRROR").rot).toBeUndefined();
    expect(await html()).toMatch(/transform:rotate\(270deg\)[^>]*>SIDE</);
  });
});

describe("#1119 計算", () => {
  const none = { flipH: false, flipV: false };
  it("文字の角度: 上下の反転は 180 度、bodyPr の rot は足す、upright は回さない", () => {
    expect(textAngle("<a:bodyPr/>", { rot: 0, flipH: false, flipV: true })).toBe(180);
    expect(textAngle(`<a:bodyPr rot="10800000"/>`, { rot: 180, ...none })).toBe(0);
    expect(textAngle(`<a:bodyPr upright="1"/>`, { rot: 45, ...none })).toBe(0);
  });

  it("入れ子のグループの合成は、内側から 1 段ずつ置いた結果と一致する", () => {
    const g = (x: number, y: number, w: number, h: number, a: string) => parseGroupXf(`<a:xfrm ${a}><a:off x="${E(x)}" y="${E(y)}"/><a:ext cx="${E(w)}" cy="${E(h)}"/><a:chOff x="0" y="0"/><a:chExt cx="${E(w)}" cy="${E(h)}"/></a:xfrm>`)!;
    const outer = g(1, 2, 6, 4, `flipH="1" ${deg(35)}`), inner = g(1, 1, 3, 2, `flipV="1" ${deg(50)}`);
    const apply = (xf: typeof outer, p: { x: number; y: number }) => rotatePoint(xf.sx * p.x + xf.tx, xf.sy * p.y + xf.ty, xf.px!, xf.py!, xf.rot!);
    const p = { x: E(0.4), y: E(0.7) };
    const want = apply(outer, apply(inner, p)), got = apply(composeXf(outer, inner), p);
    expect(got.x).toBeCloseTo(want.x, 0);
    expect(got.y).toBeCloseTo(want.y, 0);
  });

  it("縦横で縮み方の違うグループでは、横倒しの図形の幅に縦の縮みが掛かる", () => {
    const squash = { ...IDENTITY_XF, sy: 0.5 };
    const r = placeShape(squash, 0, 0, E(2), E(1), { rot: 90, ...none });
    expect([r.w, r.h]).toEqual([1, 1]);
  });

  it("斜めの線は図の背景の面に数えない。回した面は、回した後の範囲で数える", async () => {
    const page = { masterBgColor: "FFFFFF" };
    const box = { x: 2, y: 2, w: 2, h: 2 };
    const layout = (d: DecoRect) => ({ decorations: [d] }) as unknown as LayoutInfo;
    const line = last((await withShapes(cxn(xfrm(0, 0, 13, 7)))).layout.decorations);
    expect(figureBackdrop(page, layout(line), box)).toBe("#FFFFFF");
    // 横長の帯を 90 度回すと縦長になり、中央の箱を覆うが、右端の箱は覆わない。
    const band = { x: 0, y: 2, w: 6, h: 2.2, color: "112233", rot: 90 };
    expect(figureBackdrop(page, layout(band), box)).toBe("#112233");
    expect(figureBackdrop(page, layout(band), { ...box, x: 4.2 })).toBe("#FFFFFF");
    expect(decoHolds(band, 0.5, 3)).toBe(false);
    expect(decoOverlap({ ...band, rot: undefined }, { x: 5, y: 2, w: 2, h: 1 })).toBe(1);
  });
});
