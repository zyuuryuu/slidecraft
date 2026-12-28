/**
 * preview-insets-966.test.tsx — #966: プレビューの文字の枠は、PPTX と同じ内側の余白（bodyPr の lIns / tIns / rIns / bIns）を持つ。
 * 余白が無いと、プレビューで 1 行の見出しが PowerPoint で 2 行になる。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard, SLIDE_H, SLIDE_W } from "../src/components/SlidePreview";
import { DEFAULT_INSETS, textInsets } from "../src/engine/text-insets";
import { findLayout, loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { generatePptx } from "../src/engine/placeholder-filler";
import { parseMd } from "../src/engine/md-parser";

const DIR = resolve(__dirname, "../public/templates/slide");
const SCALE = 96;
const pitchBytes = () => readFileSync(resolve(DIR, readdirSync(DIR).find((f) => f.includes("Pitch"))!));
/** The Pitch template with one part rewritten. */
async function edited(part: RegExp, edit: (xml: string) => string): Promise<TemplateData> {
  const zip = await JSZip.loadAsync(pitchBytes());
  for (const f of Object.keys(zip.files).filter((x) => part.test(x))) zip.file(f, edit(await zip.file(f)!.async("string")), { createFolders: false });
  return loadTemplate(await zip.generateAsync({ type: "nodebuffer" }));
}
/** Pitch の枠が自分で書いている左右の余白（0）を外してから、試す値を書く。 */
const withInsets = (xml: string, attrs: string) => xml.replace(/<a:bodyPr\b[^>]*>/g, (t) => t.replace(/ [lr]Ins="0"/g, "").replace("<a:bodyPr", `<a:bodyPr${attrs}`));
const LAYOUT = "Content.1Body.Single";
const body = (tpl: TemplateData) => findLayout(tpl, LAYOUT)!.placeholders.find((p) => p.type === "body" && p.style.h > 3)!;
const render = (tpl: TemplateData, md: string, layout = LAYOUT) => renderToStaticMarkup(
  <SlideCard slide={parseMd(md).slides[0]} slideIndex={0} totalSlides={1} layout={findLayout(tpl, layout)} masterBgColor={tpl.masterBgColor}
    masterStaticTexts={tpl.masterStaticTexts} themeColors={tpl.themeColors} themeFonts={tpl.themeFonts} scale={SCALE} exportMode />);
/** The style of the innermost box around `text`. */
function boxStyle(html: string, text: string): Record<string, string> {
  const at = html.indexOf(text);
  expect(at, text).toBeGreaterThan(0);
  const open = html.lastIndexOf("position:absolute", at);
  const css = html.slice(html.lastIndexOf('style="', open) + 7, html.indexOf('"', open));
  return Object.fromEntries(css.split(";").map((d) => [d.slice(0, d.indexOf(":")), d.slice(d.indexOf(":") + 1)]));
}
const padding = (css: Record<string, string>) => ["left", "top", "right", "bottom"].map((s) => Math.round((parseFloat(css[`padding-${s}`]) / SCALE) * 1e4) / 1e4);

let pitch: TemplateData;
beforeAll(async () => { pitch = await loadTemplate(pitchBytes()); });

describe("#966 textInsets", () => {
  it("書かれた値、マスターの値、OOXML の既定値の順に読む", () => {
    expect(textInsets("<p:sp><a:bodyPr/></p:sp>")).toEqual(DEFAULT_INSETS);
    expect(textInsets('<p:sp><a:bodyPr wrap="square" lIns="0" tIns="182880"/></p:sp>')).toEqual({ l: 0, t: 0.2, r: 0.1, b: 0.05 });
    expect(textInsets('<p:sp><a:bodyPr rIns="0"/></p:sp>', { l: 0.3, t: 0.3, r: 0.3, b: 0.3 })).toEqual({ l: 0.3, t: 0.3, r: 0, b: 0.3 });
  });
  it("レイアウトに無ければマスターの同じ役割の枠から、レイアウトにあればそれを使う", async () => {
    const master = await edited(/slide(Master|Layout)s\/slide\1\d+\.xml$/, (x) => (x.includes("<p:sldLayout") ? withInsets(x, "") : x).replace(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?type="body"[\s\S]*?<\/p:sp>/, (sp) => sp.replace(/<a:bodyPr\b/, '<a:bodyPr lIns="274320"')));
    expect(body(master).style.insets).toEqual({ ...DEFAULT_INSETS, l: 0.3 });
    const both = await edited(/slideLayouts\/slideLayout\d+\.xml$/, (x) => withInsets(x, ' lIns="457200"'));
    expect(body(both).style.insets).toEqual({ ...DEFAULT_INSETS, l: 0.5 });
  });
});

describe("#966 プレビューの枠", () => {
  it("本文・見出し・コードの枠は、枠の位置と大きさを変えずに余白を持ち、文字を切らない", () => {
    const st = body(pitch).style;
    for (const [md, texts] of [["# 題名です\n\n- 本文です\n", ["題名です", "本文です"]], ["# 題名です\n\n```js\nconst a = 1;\n```\n", ["const a = 1;"]]] as const) {
      const html = render(pitch, md);
      for (const t of texts) {
        const css = boxStyle(html, t);
        expect(padding(css), t).toEqual([0, 0.05, 0, 0.05]); // Pitch は左右の余白を 0 にして、文字を枠の左端にそろえる
        expect([css["box-sizing"], css.overflow], t).toEqual(["border-box", "visible"]);
        if (t !== "題名です") expect([css.left, css.height]).toEqual([`${(st.x / SLIDE_W) * 100}%`, `${(st.h / SLIDE_H) * 100}%`]);
      }
    }
  });
  it("テンプレートが書いた余白は、プレビューと書き出したスライドで同じ", async () => {
    const tpl = await edited(/slideLayouts\/slideLayout\d+\.xml$/, (x) => withInsets(x, ' lIns="457200" tIns="0"'));
    const md = `<!-- slide: ${LAYOUT} -->\n# 題名です\n\n- 本文です\n`;
    expect(padding(boxStyle(render(tpl, md), "本文です"))).toEqual([0.5, 0, 0.1, 0.05]);
    const xml = await (await JSZip.loadAsync(await generatePptx(parseMd(md), tpl))).file("ppt/slides/slide1.xml")!.async("string");
    const sp = xml.match(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*本文です[\s\S]*?<\/p:sp>/)![0];
    expect(textInsets(sp)).toEqual(body(tpl).style.insets);
  });
});
