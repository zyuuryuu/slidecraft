/**
 * preview-text-inherit-1086-1091.test.tsx — 会社のテンプレートの題名・本文・フッターを、プレビューと PDF でも PPTX と
 * 同じ色・太さ・揃え・縦の位置で描く。
 *
 *  - #1086: 古い .ppt から変換したマスターの枠に残る a14:hiddenFill（使われない白い塗り）を、文字の色と読まない。
 *  - #1091: マスターの枠が決めている太さ・揃え・縦の位置・色の濃淡（tint など）を、書いていないレイアウトの枠が継承する。
 *
 * 素材: 文化庁の公開テンプレートの構造双子（Twin_Bunka93897601・Office 標準の構成）と、そのマスターに hiddenFill を足したもの。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTemplate, type TemplateData, type PlaceholderInfo } from "../src/engine/template-loader";
import { applyColorMods, parseColorMods } from "../src/engine/ooxml-color-mods";
import { statedText } from "../src/engine/placeholder-inherit";
import { paragraphToOoxml } from "../src/engine/md-to-ooxml";
import { parseMd } from "../src/engine/md-parser";
import { SlideCard } from "../src/components/SlidePreview";

const TWIN = readFileSync(resolve(__dirname, "fixtures/templates/Twin_Bunka93897601_TemplateOnly.pptx"));
const MASTER = "ppt/slideMasters/slideMaster1.xml";

/** TWIN with its master XML edited. */
async function withMaster(edit: (xml: string) => string): Promise<TemplateData> {
  const zip = await JSZip.loadAsync(TWIN);
  zip.file(MASTER, edit(await zip.file(MASTER)!.async("string")));
  return loadTemplate(await zip.generateAsync({ type: "uint8array" }));
}

const at = (t: TemplateData, layout: RegExp, type: string): PlaceholderInfo =>
  t.layouts.find((l) => layout.test(l.name))!.placeholders.find((p) => p.type === type)!;

let tpl: TemplateData;
beforeAll(async () => {
  tpl = await loadTemplate(TWIN);
});

describe("#1086 a14:hiddenFill は文字の色ではない", () => {
  it("マスターの題名・本文の色は titleStyle / bodyStyle のまま", async () => {
    const hidden =
      `<a:extLst><a:ext uri="{909E8E84-426E-40DD-AFC4-6F175D3DCCD1}"><a14:hiddenFill xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main">` +
      `<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a14:hiddenFill></a:ext></a:extLst>`;
    const t = await withMaster((xml) => xml.replace(/<\/p:spPr>/g, `${hidden}</p:spPr>`));
    expect(await t.zip.file(MASTER)!.async("string")).toContain("hiddenFill");
    const colors = (x: TemplateData) => x.layouts.flatMap((l) => l.placeholders.map((p) => p.style.fontColor));
    expect(colors(t)).toEqual(colors(tpl));
    expect(at(t, /^タイトルとコンテンツ/, "title").style.fontColor).toBe("000000");
  });

  it("枠の文字に直接書いた色は今までどおり読む", async () => {
    const t = await withMaster((xml) => xml.replace(/(<p:ph type="title"\/>[\s\S]*?)<a:lstStyle\/>/, `$1<a:lstStyle><a:lvl1pPr><a:defRPr><a:solidFill><a:srgbClr val="C00000"/></a:solidFill></a:defRPr></a:lvl1pPr></a:lstStyle>`));
    expect(at(t, /^タイトルとコンテンツ/, "title").style.fontColor).toBe("C00000");
  });
});

describe("#1091 マスターからの継承", () => {
  it("b の指定が無いマスターの題名は太字にならない", () => {
    expect(tpl.masterTitleStyle.bold).toBe(false);
    expect(at(tpl, /^タイトルとコンテンツ/, "title").style.bold).toBe(false);
  });

  it("b=\"1\" のマスターでは太字のまま。枠の b=\"0\" はそれに勝つ", async () => {
    const t = await withMaster((xml) => xml.replace(/(<p:titleStyle>[\s\S]*?<a:defRPr )/, `$1b="1" `));
    expect(at(t, /^タイトルとコンテンツ/, "title").style.bold).toBe(true);
    expect(statedText(`<p:sp><a:lvl1pPr algn="r"><a:buNone/><a:defRPr b="0"/></a:lvl1pPr></p:sp>`)).toEqual({ bold: false, align: "r", anchor: undefined });
  });

  it("縦の位置: レイアウトの anchor、無ければマスターの anchor", async () => {
    expect(at(tpl, /^タイトルとコンテンツ/, "title").anchor).toBe("ctr"); // マスター
    expect(at(tpl, /^タイトル /, "ctrTitle").anchor).toBe("b"); // レイアウト
    expect(at(tpl, /^タイトル /, "subTitle").anchor).toBeUndefined(); // どちらも無い＝上
    const t = await withMaster((xml) => xml.replace(/anchor="ctr"/g, `anchor="b"`));
    expect(at(t, /^タイトルとコンテンツ/, "title").anchor).toBe("b");
  });

  it("フッターの揃えと灰色（tx1 の tint 75%）もマスターの枠から取る", () => {
    const { align, fontColor } = at(tpl, /^タイトルとコンテンツ/, "ftr").style;
    expect({ align, fontColor }).toEqual({ align: "ctr", fontColor: "898989" });
  });

  it("プレビューは縦の位置を描く", () => {
    const deck = parseMd("# 目次\n\n- 一");
    const layout = tpl.layouts.find((l) => /^タイトルとコンテンツ/.test(l.name))!;
    const html = renderToStaticMarkup(<SlideCard slide={deck.slides[0]} slideIndex={0} totalSlides={1} layout={layout} masterBgColor="FFFFFF" scale={96} exportMode />);
    const title = html.slice(0, html.indexOf("目次")).match(/<div style="([^"]*font-weight[^"]*)"/g)!.at(-1)!;
    expect(title).toContain("justify-content:center");
    expect(title).toContain("font-weight:normal");
  });
});

describe("色の濃淡", () => {
  const mods = (xml: string) => parseColorMods(xml);
  it.each([
    ["000000", `<a:tint val="75000"/>`, "898989"], // PowerPoint が同じ色を直接書くときの値
    ["FFFFFF", `<a:lumMod val="50000"/>`, "808080"],
    ["000000", `<a:lumMod val="50000"/><a:lumOff val="50000"/>`, "808080"],
    ["FFFFFF", `<a:shade val="100000"/>`, "FFFFFF"],
    ["4472C4", "", "4472C4"],
  ])("%s %s → %s", (hex, xml, want) => {
    expect(applyColorMods(hex, mods(xml))).toBe(want);
  });
});

describe("本文の中の ### 見出し", () => {
  it("PPTX でも太字（プレビューと同じ）。ほかの行は変えない", () => {
    const [heading, body] = parseMd("# t\n\n### 売上高\n\n144億円").slides[0].placeholders.find((p) => p.idx === "1")!.paragraphs;
    expect(paragraphToOoxml(heading)).toContain(`<a:rPr b="1"/><a:t>売上高</a:t>`);
    expect(paragraphToOoxml(body)).not.toContain("b=");
  });
});
