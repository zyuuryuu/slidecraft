/**
 * template-hidden-shapes-1135.test.tsx — #1135: 見えないはずの飾りをプレビューに出さない（マスターの図形を出さない指定
 * showMasterSp="0"、選択ウィンドウで隠した図形）。三角形の頂点は、調整値の位置に描く。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderDeckToHtml } from "../src/components/deck-html-export";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { figureBackdrop } from "../src/engine/figure-backdrop";
import { masterFor } from "../src/engine/slide-masters";
import { withoutHidden } from "../src/engine/ooxml-geom";
import { parseMd } from "../src/engine/md-parser";

const BASE = readFileSync(resolve(__dirname, "fixtures/templates/Twin_Bunka93897601_TemplateOnly.pptx"));
const E = (inch: number) => Math.round(inch * 914400);
const sp = (color: string, o: { hidden?: boolean; text?: string; geom?: string } = {}) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="901" name="S"${o.hidden ? ` hidden="1"` : ""}/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${E(13.333)}" cy="${E(7.5)}"/></a:xfrm>` +
  `${o.geom ?? `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom>`}<a:solidFill><a:srgbClr val="${color}"/></a:solidFill></p:spPr>` +
  (o.text ? `<p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${o.text}</a:t></a:r></a:p></p:txBody>` : "") + `</p:sp>`;
const grp = (kids: string, hidden = false) =>
  `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="902" name="G"${hidden ? ` hidden="1"` : ""}/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="100" cy="100"/><a:chOff x="0" y="0"/><a:chExt cx="100" cy="100"/></a:xfrm></p:grpSpPr>${kids}</p:grpSp>`;

/** The bare template with `master` added to its slide master, `layout` to every layout, and optionally showMasterSp="0" on all. */
async function build(o: { master?: string; layout?: string; hide?: boolean }): Promise<{ tpl: TemplateData; html: string }> {
  const zip = await JSZip.loadAsync(BASE);
  const edit = async (name: string, f: (x: string) => string) => zip.file(name, f(await zip.file(name)!.async("string")));
  await edit("ppt/slideMasters/slideMaster1.xml", (x) => x.replace("</p:spTree>", `${o.master ?? ""}</p:spTree>`));
  for (const name of Object.keys(zip.files).filter((f) => /slideLayouts\/slideLayout\d+\.xml$/.test(f)))
    await edit(name, (x) => x.replace("</p:spTree>", `${o.layout ?? ""}</p:spTree>`).replace(/<p:sldLayout\b/, `<p:sldLayout${o.hide ? ` showMasterSp="0"` : ""}`));
  const tpl = await loadTemplate(await zip.generateAsync({ type: "uint8array" }));
  return { tpl, html: await renderDeckToHtml(parseMd("# 題\n\n- 項目"), tpl, {}) };
}

describe("#1135 マスターの飾りを出さないレイアウト", () => {
  const master = sp("AB1234", { text: "MASTERMARK" });

  it("指定のあるレイアウトでは、マスターの図形と文字を描かない。無ければ描く", async () => {
    const shown = await build({ master });
    expect(shown.html).toMatch(/background-color:#AB1234/i);
    expect(shown.html).toContain("MASTERMARK");
    expect(shown.tpl.layouts.some((l) => "hidesMasterShapes" in l)).toBe(false);

    const hidden = await build({ master, hide: true });
    expect(hidden.html).not.toMatch(/#AB1234/i);
    expect(hidden.html).not.toContain("MASTERMARK");
  });

  it("レイアウト自身の飾りと、マスターの背景・配色は残る", async () => {
    const { tpl, html } = await build({ master, layout: sp("00AA77"), hide: true });
    expect(html).toMatch(/background-color:#00AA77/i);
    const page = masterFor(tpl, tpl.layouts[0]);
    expect(page.masterDecorations).toEqual([]);
    expect(page.masterImages).toEqual([]);
    expect(page.masterStaticTexts).toEqual([]);
    expect(page.masterBgColor).toBe(tpl.masterBgColor);
    expect(page.themeColors).toBe(tpl.themeColors);
  });

  it("図の背景の色も、描かないマスターの面では決めない", async () => {
    const at = async (hide: boolean) => { const { tpl } = await build({ master, hide }); const l = tpl.layouts[0]; return figureBackdrop(masterFor(tpl, l), { ...l, decorations: [] }); };
    expect(await at(false)).toBe("#AB1234");
    expect(await at(true)).not.toBe("#AB1234");
  });
});

describe("#1135 隠した図形", () => {
  it("隠した図形と文字、隠したグループの中身を読まない。隣の図形は残る", async () => {
    const { tpl, html } = await build({ layout: sp("111AAA", { hidden: true, text: "HIDDENTEXT" }) + grp(sp("222AAA"), true) + grp(sp("333AAA") + sp("444AAA", { hidden: true })) });
    const colors = tpl.layouts[0].decorations.map((d) => d.color);
    expect(colors).toContain("333AAA");
    for (const c of ["111AAA", "222AAA", "444AAA"]) expect(colors).not.toContain(c);
    expect(html).not.toContain("HIDDENTEXT");
  });

  it("画像も落とし、隠した図形が無ければ XML に触らない", () => {
    const pic = (h: string) => `<p:pic><p:nvPicPr><p:cNvPr id="1" name="P"${h}/></p:nvPicPr></p:pic>`;
    expect(withoutHidden(pic(` hidden="1"`) + pic(""))).toBe(pic(""));
    const plain = grp(sp("111AAA")) + pic(` hidden="0"`);
    expect(withoutHidden(plain)).toBe(plain);
  });
});

describe("#1135 三角形の頂点", () => {
  const tri = (av: string) => sp("123ABC", { geom: `<a:prstGeom prst="triangle"><a:avLst>${av}</a:avLst></a:prstGeom>` });
  it("調整値の位置に描く。無ければ今までどおり中央", async () => {
    expect((await build({ layout: tri(`<a:gd name="adj" fmla="val 100000"/>`) })).html).toContain(`points="100,0 100,100 0,100"`);
    const { tpl, html } = await build({ layout: tri("") });
    expect(html).toContain(`points="50,0 100,100 0,100"`);
    expect(tpl.layouts[0].decorations.at(-1)).not.toHaveProperty("apex");
  });
});
