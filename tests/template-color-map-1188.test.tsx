/**
 * template-color-map-1188.test.tsx — #1188: レイアウトが <a:overrideClrMapping> で明暗の配色を入れ替えていたら、地・文字・
 * マスターから来るものも、その配色で描く。PPTX の書き出しと、指定の無いテンプレートは変わらない。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { generatePptx } from "../src/engine/placeholder-filler";
import { loadTemplate } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { masterFor } from "../src/engine/slide-masters";
import { gradFillCss } from "../src/engine/ooxml-fill";
import { cornerRadii, presetPath } from "../src/engine/shape-path";
import { parseMd } from "../src/engine/md-parser";
import { renderDeckToHtml } from "../src/components/deck-html-export";

const BASE = readFileSync(resolve(__dirname, "fixtures/templates/Twin_Bunka93897601_TemplateOnly.pptx"));
const MASTER = "ppt/slideMasters/slideMaster1.xml";
const MAP = (dark: boolean) => `bg1="${dark ? "dk1" : "lt1"}" tx1="${dark ? "lt1" : "dk1"}" bg2="${dark ? "dk2" : "lt2"}" tx2="${dark ? "lt2" : "dk2"}" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"`;

/** A template whose page and title take their colours from bg1 / tx1; `dark` = every layout turns the two around. */
async function template(override?: "dark" | "same") {
  const zip = await JSZip.loadAsync(BASE);
  const edit = async (f: string, change: (xml: string) => string) => zip.file(f, change(await zip.file(f)!.async("string")));
  await edit(MASTER, (x) => x
    .replace(/<p:clrMap\b[^>]*\/>/, `<p:clrMap ${MAP(false)}/>`)
    .replace(/<p:bg>[\s\S]*?<\/p:bg>|(?=<p:spTree>)/, `<p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>`)
    .replace(/<p:titleStyle>[\s\S]*?<\/p:titleStyle>/, `<p:titleStyle><a:lvl1pPr><a:defRPr sz="4000"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill></a:defRPr></a:lvl1pPr></p:titleStyle>`));
  for (const f of Object.keys(zip.files).filter((n) => /slideLayouts\/slideLayout\d+\.xml$/.test(n))) {
    if (override) await edit(f, (x) => x.replace(/<p:clrMapOvr>[\s\S]*?<\/p:clrMapOvr>|(?=<\/p:sldLayout>)/, `<p:clrMapOvr><a:overrideClrMapping ${MAP(override === "dark")}/></p:clrMapOvr>`));
  }
  return loadTemplate(await zip.generateAsync({ type: "uint8array" }));
}
const DECK = parseMd("# 題\n\n- 項目");

describe("#1188 レイアウトの配色の入れ替え", () => {
  it("地と文字の色、図に渡すテーマの色が入れ替わる", async () => {
    const [plain, dark] = [await template(), await template("dark")];
    const { dk1, lt1 } = plain.themeColors;
    const [p, d] = [masterFor(plain, plain.layouts[0]), masterFor(dark, dark.layouts[0])];
    expect([p.masterBgColor, p.masterTitleStyle.fontColor]).toEqual([lt1, dk1]);
    expect([d.masterBgColor, d.masterTitleStyle.fontColor, d.themeColors.bg1, d.themeColors.tx1]).toEqual([dk1, lt1, dk1, lt1]);
    expect(await renderDeckToHtml(DECK, dark, {})).toContain(`background-color:#${dk1}`);
    expect(dark.masterBgColor).toBe(lt1); // the template's own values stay the master's
  });

  it("マスターと同じ配色を書いているだけなら、何も変わらない", async () => {
    const [plain, same] = [await template(), await template("same")];
    expect(same.layouts).toEqual(plain.layouts);
  });

  it("別のマスターとは数えない（名前もレイアウト選びも変わらない）。書き出すスライドも変わらない", async () => {
    const [plain, dark] = [await template(), await template("dark")];
    expect(dark.layouts.map((l) => l.name)).toEqual(plain.layouts.map((l) => l.name));
    expect(buildCatalog(dark).some((e) => e.master)).toBe(false);
    const slide = async (t: typeof plain) => (await JSZip.loadAsync((await generatePptx(DECK, t)) as Uint8Array)).file("ppt/slides/slide1.xml")!.async("string");
    expect(await slide(dark)).toBe(await slide(plain));
  });
});

describe("#1188 見比べで見つかった、色の読み違い", () => {
  it("グラデーションの点は、書かれた順でなく位置の順に並べる。円の中心は、省いた辺を 0 として求める", () => {
    const xml = `<a:gradFill><a:gsLst><a:gs pos="82000"><a:srgbClr val="000000"/></a:gs><a:gs pos="0"><a:srgbClr val="00CEF1"/></a:gs></a:gsLst><a:path path="circle"><a:fillToRect l="100000" t="100000"/></a:path></a:gradFill>`;
    expect(gradFillCss(xml, {})).toEqual({ css: "radial-gradient(circle farthest-corner at 100% 100%, #00CEF1 0%, #000000 82%)", first: "00CEF1" });
  });

  it("枠線と線の透明度を読む。グラデーションの線は、平均の透明度の 1 色で描く", async () => {
    const box = `<a:xfrm><a:off x="914400" y="914400"/><a:ext cx="1828800" cy="914400"/></a:xfrm>`;
    const line = (fill: string) => `<a:ln w="12700">${fill}</a:ln>`;
    const see = (alpha: number) => `<a:srgbClr val="AA0000"><a:alpha val="${alpha}"/></a:srgbClr>`;
    const last = async (xml: string) => {
      const zip = await JSZip.loadAsync(BASE), f = "ppt/slideLayouts/slideLayout1.xml";
      zip.file(f, (await zip.file(f)!.async("string")).replace("</p:spTree>", `${xml}</p:spTree>`));
      return (await loadTemplate(await zip.generateAsync({ type: "uint8array" }))).layouts[0].decorations.at(-1)!;
    };
    const sp = (ln: string) => `<p:sp><p:nvSpPr><p:cNvPr id="901" name="S"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${box}<a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/>${ln}</p:spPr></p:sp>`;
    expect((await last(sp(line(`<a:solidFill>${see(40000)}</a:solidFill>`)))).border).toBe("AA000066");
    expect((await last(sp(line(`<a:gradFill><a:gsLst><a:gs pos="0">${see(60000)}</a:gs><a:gs pos="100000">${see(20000)}</a:gs></a:gsLst></a:gradFill>`)))).border).toBe("AA000066");
    const cxn = `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="902" name="L"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${box}<a:prstGeom prst="line"><a:avLst/></a:prstGeom>${line(`<a:solidFill>${see(40000)}</a:solidFill>`)}</p:spPr></p:cxnSp>`;
    expect(await last(cxn)).toMatchObject({ color: "AA0000", alpha: 0.4 });
  });

  it("図形の調整値は、2 つ目からも読む", () => {
    const geom = (prst: string, a: number, b: number) => `<a:prstGeom prst="${prst}"><a:avLst><a:gd name="adj1" fmla="val ${a}"/><a:gd name="adj2" fmla="val ${b}"/></a:avLst></a:prstGeom>`;
    expect(cornerRadii(geom("round2SameRect", 0, 50000), 4, 2)).toEqual([0, 0, 1, 1]);
    expect(presetPath(geom("arc", 0, 10800000), { cx: 200, cy: 100 })!.path).toBe("M200 50 A100 50 0 0 1 0 50");
    expect(presetPath(geom("arc", 0, 16200000), { cx: 200, cy: 100 })!.path).toBe("M200 50 A100 50 0 1 1 100 0");
  });
});
