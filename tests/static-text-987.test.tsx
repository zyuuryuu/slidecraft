// @vitest-environment jsdom
/** static-text-987.test.tsx — #987: テンプレの固定文字（「Company Confidential」等）を枠で切らず、図形の書体と行数で描く。 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { SlideCard } from "../src/components/SlidePreview";
import { loadTemplate, autoSelectLayout } from "../src/engine/template-loader";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { buildCatalog } from "../src/engine/template-catalog";
import { parseMd } from "../src/engine/md-parser";

const BASE = resolve(__dirname, "../public/templates/slide/技術報告_スタンダード水色_TemplateOnly.pptx");
const MASTER = "ppt/slideMasters/slideMaster1.xml";
const emu = (inch: number) => Math.round(inch * 914400);

interface Label { text?: string; w?: number; h?: number; body?: string; autofit?: string; algn?: string; font?: string }

/** 同梱テンプレのマスター右下に、会社テンプレと同じ形（幅 0.84in・高さ 0.13in・8pt・spAutoFit）の固定文字を足す。 */
async function withLabel({ text = "Company Confidential", w = 0.84, h = 0.13, body = 'wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" horzOverflow="overflow"', autofit = "<a:spAutoFit/>", algn = "l", font = "" }: Label = {}) {
  const zip = await JSZip.loadAsync(readFileSync(BASE));
  const sp = `<p:sp><p:nvSpPr><p:cNvPr id="990" name="Confidential"/><p:cNvSpPr txBox="1"/><p:nvPr userDrawn="1"/></p:nvSpPr>`
    + `<p:spPr><a:xfrm><a:off x="${emu(11.9)}" y="${emu(7.2)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>`
    + `<p:txBody><a:bodyPr ${body}>${autofit}</a:bodyPr><a:lstStyle/><a:p><a:pPr algn="${algn}"/><a:r><a:rPr lang="en-US" sz="800">${font}</a:rPr><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp>`;
  const xml = await zip.file(MASTER)!.async("string");
  zip.file(MASTER, xml.replace("</p:spTree>", `${sp}</p:spTree>`));
  return loadTemplate(await zip.generateAsync({ type: "nodebuffer" }));
}

async function render(label?: Label): Promise<{ el: HTMLElement; text: string }> {
  const tpl = await withLabel(label);
  const deck = parseMd("# 表紙\n\n---\n\n# 本文\n\n- a");
  const slide = deck.slides[1];
  const layout = findSlideLayout(tpl, slide, autoSelectLayout(slide, 1, 2, buildCatalog(tpl)));
  const box = document.createElement("div");
  box.innerHTML = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={1} totalSlides={2} layout={layout} masterBgColor={tpl.masterBgColor}
    masterStaticTexts={tpl.masterStaticTexts} themeColors={tpl.themeColors} themeFonts={tpl.themeFonts} scale={96} exportMode />);
  const el = [...box.querySelectorAll<HTMLElement>("div")].filter((d) => d.textContent === (label?.text ?? "Company Confidential")).at(-1)!;
  return { el, text: el.textContent! };
}

describe("#987 テンプレの固定文字", () => {
  it("幅が足りない 1 行の枠でも、切らず、折り返さない", async () => {
    const { el, text } = await render();
    expect(text).toBe("Company Confidential");
    expect(el.style.overflow).toBe("visible");
    expect(el.style.whiteSpace).toBe("pre");
  });

  it.each([["l", "flex-start"], ["ctr", "center"], ["r", "flex-end"]])("はみ出す向きは文字の揃えに従う（%s）", async (algn, justify) => {
    expect((await render({ algn })).el.style.justifyContent).toBe(justify);
  });

  it("元の図形が切る設定のときだけ切る", async () => {
    const { el } = await render({ body: 'wrap="square" vertOverflow="clip" horzOverflow="clip"' });
    expect(el.style.overflow).toBe("hidden");
  });

  it("2 行ぶんの高さの枠は、これまでどおり折り返す", async () => {
    expect((await render({ h: 0.3 })).el.style.whiteSpace).toBe("pre-wrap");
  });

  it("wrap=none の枠は高さに関係なく折り返さない", async () => {
    expect((await render({ h: 0.5, body: 'wrap="none"' })).el.style.whiteSpace).toBe("pre");
  });

  it("枠の何倍も長い文は、文字に合わせて伸びる枠でなければ折り返す（スライドの外まで 1 行で伸ばさない）", async () => {
    const text = "Company Confidential ".repeat(6).trim();
    expect((await render({ text, autofit: "<a:noAutofit/>" })).el.style.whiteSpace).toBe("pre-wrap");
  });

  it("図形に書いた書体で描き、無ければスライドの本文の書体を引き継ぐ", async () => {
    const own = (await render({ font: '<a:latin typeface="Arial Narrow"/><a:ea typeface="Meiryo"/>' })).el.style.fontFamily;
    expect(own).toMatch(/^"?Arial Narrow"?, Meiryo, .*sans-serif$/);
    expect((await render()).el.style.fontFamily).toBe("");
  });

  it("テーマの書体を指す指定は、実際の書体名に直す", async () => {
    const f = (await render({ font: '<a:latin typeface="+mj-lt"/><a:ea typeface="+mj-ea"/>' })).el.style.fontFamily;
    expect(f).toContain("Yu Gothic");
    expect(f).not.toContain("+");
  });
});
