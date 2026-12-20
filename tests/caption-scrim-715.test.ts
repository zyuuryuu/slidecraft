/**
 * caption-scrim-715.test.ts — #715 所見 2: Campaign の全面画像スライドで、キャプションの背後に半透明の帯
 * （スクリム＝文字を読みやすくするために画像と文字の間に敷く半透明の矩形）を 1 つ描く。
 *
 * #672 はレイアウトの地（<p:bg>）を濃色にしたが、`{behind=1}` の背景画像はスライドの最背面に描かれて地を覆うので、
 * 明るい写真の上ではキャプション（canvas 色の文字）が読みにくい場面が残る。レイアウトに置く図形も画像の下に
 * 隠れるため、帯はスライド側（背景画像の直後・プレースホルダより前）に描く。
 *
 *  1. Campaign × manuscript-07 の全面画像スライド（3 枚目）に帯が 1 つ: 背景画像の直後・キャプションより前・
 *     キャプション枠と同じ箱・半透明。ほかのスライドには描かない。
 *  2. コントラスト: 帯の下が白（最も明るい写真）でも黒でも、帯を合成した色とキャプションの文字色の比が 4.5:1 以上
 *     （WCAG 2.2 1.4.3・#683 と同じ相対輝度の式）。
 *  3. Campaign 以外の出荷テンプレでは帯を 1 つも描かない（出力の byte 単位の不変は visual-baseline-392 の golden と
 *     PR 本文の全テンプレ×全サンプルの part 比較で確認）。
 *  4. プレビューも同じ帯を描く（WYSIWYG）: 判定と箱は captionScrims 1 関数（R8）。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { CAMPAIGN_PRESET, writePresetTemplate } from "../src/engine/template-presets";
import { loadTemplate, autoSelectLayout, findLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { generatePptx } from "../src/engine/placeholder-filler";
import { parseMd } from "../src/engine/md-parser";
import { captionScrims } from "../src/engine/caption-scrim";
import { SlideCard } from "../src/components/SlidePreview";

const ROOT = resolve(__dirname, "..");
const TPL_DIR = resolve(ROOT, "public/templates/slide");
const DECK = resolve(ROOT, "samples/manuscript-07-campaign.md");
const EMU = (inch: number) => Math.round(inch * 914400);

const rgb = (hex: string) => [16, 8, 0].map((sh) => ((parseInt(hex, 16) >> sh) & 255) / 255);
const lum = (hex: string) => {
  const [r, g, b] = rgb(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
/** 色 fg を不透明度 alpha で地 bg に重ねた色（sRGB 値の線形補間＝PowerPoint の塗りの合成）。 */
const over = (fg: string, alpha: number, bg: string) =>
  rgb(fg).map((c, i) => Math.round((alpha * c + (1 - alpha) * rgb(bg)[i]) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();

let tpl: TemplateData;
let slidesXml: string[];
beforeAll(async () => {
  tpl = await loadTemplate(await writePresetTemplate(CAMPAIGN_PRESET));
  const z = await JSZip.loadAsync(await generatePptx(parseMd(readFileSync(DECK, "utf8")), tpl));
  slidesXml = await Promise.all(Array.from({ length: 10 }, (_v, i) => z.file(`ppt/slides/slide${i + 1}.xml`)!.async("string")));
});

const scrimsIn = (xml: string) => xml.match(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?name="CaptionScrim"[\s\S]*?<\/p:sp>/g) ?? [];

describe("1. 全面画像スライドに帯が 1 つ", () => {
  it("3 枚目（Image.FullBleed+1Caption）: 背景画像の直後・キャプションより前・キャプション枠と同じ箱・半透明", () => {
    const xml = slidesXml[2];
    const scrims = scrimsIn(xml);
    expect(scrims).toHaveLength(1);
    const layout = tpl.layouts.find((l) => l.name === "Image.FullBleed+1Caption")!;
    const caption = layout.placeholders.find((p) => p.name === "Caption.BottomLeft")!.style;
    expect(scrims[0]).toContain(`<a:off x="${EMU(caption.x)}" y="${EMU(caption.y)}"/>`);
    expect(scrims[0]).toContain(`<a:ext cx="${EMU(caption.w)}" cy="${EMU(caption.h)}"/>`);
    expect(scrims[0]).toMatch(/<a:srgbClr val="[0-9A-F]{6}"><a:alpha val="\d+"\/><\/a:srgbClr>/);
    expect(scrims[0]).toContain("<a:ln><a:noFill/></a:ln>");
    const pic = xml.indexOf("<p:pic>");
    const scrim = xml.indexOf('name="CaptionScrim"');
    const captionText = xml.indexOf("<a:t>夕凪"); // the caption run（画像の alt にも同じ語がある）
    expect(pic).toBeGreaterThan(-1);
    expect(pic).toBeLessThan(scrim);
    expect(scrim).toBeLessThan(captionText);
  });

  it("ほかの 9 枚には描かない", () => {
    slidesXml.forEach((xml, i) => { if (i !== 2) expect(scrimsIn(xml), `slide ${i + 1}`).toEqual([]); });
  });

  it("背景画像が無い（全レイアウト見本と同じ画像なし）とき・キャプションが空のときは描かない", () => {
    const layout = tpl.layouts.find((l) => l.name === "Image.FullBleed+1Caption")!;
    expect(captionScrims(layout, false, () => true)).toEqual([]);
    expect(captionScrims(layout, true, () => false)).toEqual([]);
    expect(captionScrims(layout, true, () => true)).toHaveLength(1);
  });
});

describe("2. コントラスト（帯の上で 4.5:1 以上）", () => {
  it("帯の下が白でも黒でも、合成色とキャプションの文字色の比が 4.5:1 以上", () => {
    const layout = tpl.layouts.find((l) => l.name === "Image.FullBleed+1Caption")!;
    const fontColor = layout.placeholders.find((p) => p.name === "Caption.BottomLeft")!.style.fontColor;
    const [s] = captionScrims(layout, true, () => true);
    for (const photo of ["FFFFFF", "000000", "808080"]) {
      expect(contrast(over(s.color, s.alpha, photo), fontColor), photo).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("書き出した帯の色・不透明度は captionScrims と一致（R8）", () => {
    const layout = tpl.layouts.find((l) => l.name === "Image.FullBleed+1Caption")!;
    const [s] = captionScrims(layout, true, () => true);
    expect(scrimsIn(slidesXml[2])[0]).toContain(`<a:srgbClr val="${s.color}"><a:alpha val="${Math.round(s.alpha * 100000)}"/></a:srgbClr>`);
  });
});

// #838: Pitch も（#839 でマガジンも）全面画像＋キャプション（Image.FullBleed+1Caption）を持つようになったので、対象は「そのレイアウトを
// 持たない出荷テンプレ」（帯はそのレイアウトのキャプションにだけ描く）。
describe("3. 全面画像のレイアウトを持たない出荷テンプレには描かない", () => {
  const others = readdirSync(TPL_DIR).filter((f) => f.endsWith(".pptx") && !f.includes("Campaign") && !f.includes("Pitch") && !f.includes("マガジン")).sort();
  it.each(others)("%s × manuscript-07 / visuals.md: 帯 0", async (file) => {
    const t = await loadTemplate(new Uint8Array(readFileSync(resolve(TPL_DIR, file))));
    expect(t.layouts.some((l) => l.name === "Image.FullBleed+1Caption")).toBe(false);
    for (const md of [DECK, resolve(ROOT, "tests/fixtures/slideir-baseline/visuals.md")]) {
      const z = await JSZip.loadAsync(await generatePptx(parseMd(readFileSync(md, "utf8")), t));
      const names = Object.keys(z.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
      for (const n of names) expect(await z.file(n)!.async("string"), `${file} ${n}`).not.toContain("CaptionScrim");
    }
  });
});

describe("4. プレビューも同じ帯を描く（WYSIWYG）", () => {
  const render = (i: number) => {
    const deck = parseMd(readFileSync(DECK, "utf8"));
    const name = autoSelectLayout(deck.slides[i], i, deck.slides.length, buildCatalog(tpl));
    return renderToStaticMarkup(createElement(SlideCard, {
      slide: { ...deck.slides[i], layout: name }, slideIndex: i, totalSlides: deck.slides.length,
      layout: findLayout(tpl, name), masterBgColor: tpl.masterBgColor, masterDecorations: tpl.masterDecorations,
      masterStaticTexts: tpl.masterStaticTexts, scale: 96, exportMode: true,
    }));
  };
  it("全面画像スライドに data-caption-scrim が 1 つ・ほかのスライド（Media）には無い", () => {
    expect(render(2).match(/data-caption-scrim/g) ?? []).toHaveLength(1);
    expect(render(4)).not.toContain("data-caption-scrim");
  });
});
