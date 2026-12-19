/**
 * table-header-theme-869.test.ts — 表のヘッダの塗りをテンプレのテーマ色から取る（#869）。
 *
 * それまでヘッダは紺 1E2761 に固定で、ワイン・金・緑などのテンプレでも紺が出て配色が崩れた。
 *  (a) tableHeaderColors: 塗り＝テーマの accent1、文字＝lt1 と dk1 のうち塗りとの比が高い方（lt1 が 4.5:1 以上なら lt1）。
 *      テーマ色が無ければ従来の紺／白（テーマを持たない入力は従来どおり）。
 *  (b) PPTX はテーマ参照（schemeClr）で書く（PowerPoint でテーマを替えると追従する。before-after.ts と同じ方針）。
 *  (c) プレビュー（SlideCard）は同じ関数の解決済みの色で描く（R8: 一致）。
 *  (d) 生成する全プリセットでヘッダの文字と塗りの比が 4.5:1 以上。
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
    expect(tableHeaderColors({ accent1: "C4461A", lt1: "FFFFFF", dk1: "2A1E24" })).toEqual({ fill: "C4461A", text: "FFFFFF", fillScheme: "accent1", textScheme: "lt1" });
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
