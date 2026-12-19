/**
 * table-header-theme-869.test.ts — 表のヘッダの塗りをテンプレのテーマ色から取る（#869）。
 *
 * それまでヘッダは紺 1E2761 に固定で、ワイン・金・緑などのテンプレでも紺が出て配色が崩れた。
 *  (a) tableHeaderColors: 塗り＝テーマの accent1、文字＝lt1 と dk1 のうち塗りとの比が高い方（lt1 が 4.5:1 以上なら lt1）。
 *      テーマ色が無ければ従来の紺／白（テーマを持たない入力は従来どおり）。
 *  (b) PPTX はテーマ参照（schemeClr）で書く（PowerPoint でテーマを替えると追従する。before-after.ts と同じ方針）。
 *  (c) プレビュー（SlideCard）は同じ関数の解決済みの色で描く（R8: 一致）。
 *  (d) 生成する全プリセットでヘッダの文字と塗りの比が 4.5:1 以上。
 *  (e) 本文行もテーマの色: 地＝lt1、文字＝dk1、縞＝lt1 に dk1 を 6% 混ぜた色、罫線＝22%。暗い地のテンプレ（Executive）で
 *      白い表が浮かない（2026-12-19 指摘）。lt1 と dk1 の比が 4.5:1 未満のテーマでは従来の白／縞のまま。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { tableHeaderColors, tableGraphicFrameXml } from "../src/engine/table-ooxml";
import { loadTemplate } from "../src/engine/template-loader";
import { parseMd } from "../src/engine/md-parser";
import { generatePptx } from "../src/engine/placeholder-filler";
import { presetToSpec } from "../src/engine/template-presets";
import { PRESET_ARTIFACTS } from "../scripts/gen-preset-templates";
import { luminance } from "../src/engine/ooxml-resolve";
import { SlideCard } from "../src/components/SlidePreview";

const ratio = (a: string, b: string) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const BOX = { x: 1, y: 1, w: 8, h: 3 };

describe("#869 (a) tableHeaderColors", () => {
  it("テーマが無ければ従来の紺／白（srgb）", () => {
    expect(tableHeaderColors(undefined)).toEqual({ fill: "1E2761", text: "FFFFFF" });
    expect(tableHeaderColors({})).toEqual({ fill: "1E2761", text: "FFFFFF" });
  });
  it("塗りは accent1、文字は lt1（比 4.5:1 以上）", () => {
    expect(tableHeaderColors({ accent1: "C4461A", lt1: "FFFFFF", dk1: "2A1E24" })).toMatchObject({ fill: "C4461A", text: "FFFFFF", fillScheme: "accent1", textScheme: "lt1" });
  });
  it("lt1 が読めない塗り（明るい金）では dk1", () => {
    // Executive: lt1 は暗いカード色、dk1 は明るい本文色 → 金の上では暗い方（lt1）が読める
    const c = tableHeaderColors({ accent1: "E3A63A", lt1: "26262C", dk1: "E8E6E1" });
    expect(c.textScheme).toBe("lt1");
    const d = tableHeaderColors({ accent1: "F2C14E", lt1: "FFFFFF", dk1: "1A1A1A" });
    expect(d).toMatchObject({ text: "1A1A1A", textScheme: "dk1" });
  });
});

describe("#869 (b) PPTX はテーマ参照で書く", () => {
  it("ヘッダのセルは schemeClr accent1 の塗りと schemeClr lt1 の文字", () => {
    const xml = tableGraphicFrameXml([["A", "B"], ["1", "2"]], true, BOX, 10, undefined, tableHeaderColors({ accent1: "0B6FB0", lt1: "FFFFFF", dk1: "2E3A46" }));
    const head = xml.match(/<a:tr[\s\S]*?<\/a:tr>/)![0];
    expect(head).toContain(`<a:schemeClr val="accent1"/>`);
    expect(head).toContain(`<a:schemeClr val="lt1"/>`);
    expect(xml).not.toContain("1E2761");
  });
  it("テーマ無し（従来）は紺の srgb のまま", () => {
    expect(tableGraphicFrameXml([["A"], ["1"]], true, BOX, 10)).toContain(`<a:srgbClr val="1E2761"/>`);
  });
  it("生成した Pitch で書き出した表のヘッダが accent1 になる", async () => {
    const tpl = await loadTemplate(readFileSync(resolve(__dirname, "../public/templates/slide/セールスピッチ_Pitch_TemplateOnly.pptx")));
    const zip = await JSZip.loadAsync(await generatePptx(parseMd("# 料金\n\n| 項目 | 金額 |\n|---|---|\n| A | 1 |"), tpl));
    const slide = await zip.file("ppt/slides/slide1.xml")!.async("string");
    expect(slide).toContain(`<a:schemeClr val="accent1"/>`);
    expect(slide).not.toContain("1E2761");
  });
});

describe("#869 (c) プレビューは同じ色で描く（R8）", () => {
  it("SlideCard のヘッダのセルの背景・文字が tableHeaderColors の解決済みの色", async () => {
    const tpl = await loadTemplate(readFileSync(resolve(__dirname, "../public/templates/slide/セールスピッチ_Pitch_TemplateOnly.pptx")));
    const deck = parseMd("# 料金\n\n| 項目 | 金額 |\n|---|---|\n| A | 1 |");
    const layout = tpl.layouts.find((l) => l.name === "Table.1Table.Single+1Source")!;
    const html = renderToStaticMarkup(createElement(SlideCard, { slide: { ...deck.slides[0], layout: layout.name }, slideIndex: 0, layout, scale: 72, isActive: false, onClick: () => {}, themeColors: tpl.themeColors } as never));
    const c = tableHeaderColors(tpl.themeColors);
    expect(html).toContain(`background:#${c.fill}`);
    expect(html).toContain(`color:#${c.text}`);
    expect(html).not.toContain("1E2761");
  });
});

describe("#869 (d) 生成する全プリセットでヘッダの文字が読める", () => {
  for (const { preset } of PRESET_ARTIFACTS) {
    it(preset.name, () => {
      const p = presetToSpec(preset).palette;
      const c = tableHeaderColors({ accent1: p.accent, lt1: p.canvas, dk1: p.bodyText });
      expect(ratio(c.fill, c.text)).toBeGreaterThanOrEqual(4.5);
    });
  }
});

describe("#869 (e) 本文行もテーマの色", () => {
  const EXEC = { accent1: "E3A63A", lt1: "26262C", dk1: "E8E6E1" };
  it("テーマ無しは従来の白・縞・罫線（body なし）", () => {
    expect(tableHeaderColors(undefined).body).toBeUndefined();
    const xml = tableGraphicFrameXml([["A"], ["1"], ["2"]], true, BOX, 10);
    expect(xml).toContain(`<a:srgbClr val="F1F4F9"/>`);
    expect(xml).toContain(`<a:srgbClr val="1E293B"/>`);
  });
  it("Executive: 本文行の地は lt1（暗いカード色）、文字は dk1、縞と罫線は lt1 と dk1 の間", () => {
    const c = tableHeaderColors(EXEC);
    expect(c.body).toMatchObject({ fill: "26262C", text: "E8E6E1", fillScheme: "lt1", textScheme: "dk1" });
    expect(luminance(c.body!.band)).toBeGreaterThan(luminance("26262C"));
    expect(luminance(c.body!.border)).toBeGreaterThan(luminance(c.body!.band));
    const xml = tableGraphicFrameXml([["A"], ["1"], ["2"]], true, BOX, 10, undefined, c);
    const rows = xml.match(/<a:tr[\s\S]*?<\/a:tr>/g)!;
    expect(rows[1]).toContain(`<a:schemeClr val="lt1"/>`); // ri=1: 縞なし（地＝lt1）
    expect(rows[2]).toContain(`<a:srgbClr val="${c.body!.band}"/>`); // ri=2: 縞（ri が偶数の本文行）
    expect(xml).toContain(`<a:schemeClr val="dk1"/>`);
    expect(xml).not.toContain("F1F4F9");
  });
  it("lt1 と dk1 の比が足りないテーマは従来の本文色", () => {
    expect(tableHeaderColors({ accent1: "336699", lt1: "FFFFFF", dk1: "BBBBBB" }).body).toBeUndefined();
  });
  for (const { preset } of PRESET_ARTIFACTS) {
    it(`${preset.name}: 本文行の文字が地・縞の両方で 4.5:1 以上`, () => {
      const p = presetToSpec(preset).palette;
      const b = tableHeaderColors({ accent1: p.accent, lt1: p.canvas, dk1: p.bodyText }).body!;
      expect(ratio(b.text, b.fill)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(b.text, b.band)).toBeGreaterThanOrEqual(4.5);
    });
  }
  it("プレビューも同じ本文の色（R8）", async () => {
    const tpl = await loadTemplate(readFileSync(resolve(__dirname, "../public/templates/slide/エグゼクティブ_Executive_TemplateOnly.pptx")));
    const deck = parseMd("# 料金\n\n| 項目 | 金額 |\n|---|---|\n| A | 1 |\n| B | 2 |");
    const layout = tpl.layouts.find((l) => l.name === "Table.1Table.Single+1Source")!;
    const html = renderToStaticMarkup(createElement(SlideCard, { slide: { ...deck.slides[0], layout: layout.name }, slideIndex: 0, layout, scale: 72, isActive: false, onClick: () => {}, themeColors: tpl.themeColors } as never));
    const b = tableHeaderColors(tpl.themeColors).body!;
    expect(html).toContain(`background:#${b.fill}`);
    expect(html).toContain(`background:#${b.band}`);
    expect(html).toContain(`color:#${b.text}`);
    expect(html).toContain(`#${b.border}`);
    expect(html).not.toContain("F1F4F9");
  });
});
