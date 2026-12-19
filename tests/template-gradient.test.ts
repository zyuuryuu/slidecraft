/**
 * template-gradient.test.ts — 生成テンプレのグラデーション（オーナー依頼 2026-12-19「背景をもっとプロっぽく。
 * グラデーションを表現できないなら追加要件として開発しろ」「パワポの機能でできることにして、HTML エンジン側で
 * 再現する」）。
 *
 *  (a) writer: レイアウトの地（<p:bg>）と装飾を PowerPoint のグラデーション塗り（<a:gradFill>、線形 <a:lin>・
 *      放射 <a:path path="circle">）で書く。色はパレットのキーか 6 桁の 16 進。
 *  (b) 読み戻し（R8）: loadTemplate が同じ指定を CSS の linear-gradient / radial-gradient に直す
 *      （プレビュー＝SlidePreview が描く文字列）。角度・停止位置・中心が一致する。
 *  (c) 多角形の装飾にグラデーションがあるとき、プレビューは clip-path で同じ形に塗る（SVG の単色に落とさない）。
 */
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { writeTemplate } from "../src/engine/template-writer";
import { presetToSpec, PITCH_PRESET } from "../src/engine/template-presets";
import { loadTemplate } from "../src/engine/template-loader";
import { BUILTIN_LAYOUTS, type LayoutDef } from "../src/engine/template-layout-library";
import { gradFillXml } from "../src/engine/template-gradient";
import { gradFillCss } from "../src/engine/ooxml-fill";
import { SlideCard } from "../src/components/SlidePreview";

const base = BUILTIN_LAYOUTS.find((d) => d.name === "Title.1Title.Single")!;
const palette = presetToSpec(PITCH_PRESET).palette;

async function roundTrip(def: LayoutDef) {
  const tpl = await loadTemplate(await writeTemplate({ ...presetToSpec(PITCH_PRESET), layouts: [def] }));
  return tpl.layouts[0];
}

describe("(a)(b) 線形・放射のグラデーションを書き、同じ指定で読み戻す", () => {
  it("線形: <a:lin ang> は 60000 分の 1 度・停止位置は 1000 分の 1 %、パレットのキーは色に解決", () => {
    const xml = gradFillXml({ angle: 45, stops: [{ pos: 0, color: "accent" }, { pos: 100, color: "112233" }] }, palette);
    expect(xml).toBe(
      `<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="${palette.accent}"/></a:gs>` +
        `<a:gs pos="100000"><a:srgbClr val="112233"/></a:gs></a:gsLst><a:lin ang="2700000" scaled="0"/></a:gradFill>`,
    );
  });

  it("放射: <a:path path=\"circle\"> と中心（fillToRect）を書き、CSS の radial-gradient に読み戻す", () => {
    const xml = gradFillXml({ radial: { cx: 0.75, cy: 0.3 }, stops: [{ pos: 0, color: "FFFFFF" }, { pos: 100, color: "000000" }] }, palette);
    expect(xml).toContain(`<a:path path="circle"><a:fillToRect l="75000" t="30000" r="25000" b="70000"/></a:path>`);
    expect(gradFillCss(xml, {})?.css).toBe("radial-gradient(circle farthest-corner at 75% 30%, #FFFFFF 0%, #000000 100%)");
  });

  it("レイアウトの地のグラデーション: <p:bg> に書き、backgroundGradient として読む", async () => {
    const l = await roundTrip({ ...base, bgGradient: { angle: 90, stops: [{ pos: 0, color: "background" }, { pos: 100, color: "000000" }] } });
    expect(l.backgroundGradient).toBe(`linear-gradient(180deg, #${palette.background} 0%, #000000 100%)`);
    // 単色の代表（キャプションの帯・コントラストの判定が読む）は最初の停止色（loader の extractBackground の既存の挙動）
    expect(l.background).toBe(palette.background);
  });

  it("装飾のグラデーション: 楕円も四角も gradient（CSS）を持つ", async () => {
    const g = { angle: 0, stops: [{ pos: 0, color: "accent" as const }, { pos: 100, color: "accent2" as const }] };
    const l = await roundTrip({ ...base, decos: [{ x: 1, y: 1, w: 2, h: 2, color: "accent", shape: "ellipse", gradient: g }, { x: 4, y: 1, w: 2, h: 1, color: "accent", gradient: g }] });
    const css = `linear-gradient(90deg, #${palette.accent} 0%, #${palette.accent2} 100%)`;
    expect(l.decorations.filter((d) => d.gradient).map((d) => [d.prst ?? "rect", d.gradient])).toEqual([["ellipse", css], ["rect", css]]);
  });
});

describe("(c) プレビュー: 多角形のグラデーションは clip-path で塗る", () => {
  it("平行四辺形に gradient があれば div＋clip-path＋background-image（SVG の単色ではない）", async () => {
    const g = { angle: 0, stops: [{ pos: 0, color: "accent" as const }, { pos: 100, color: "accent2" as const }] };
    const layout = await roundTrip({ ...base, decos: [{ x: 7, y: 0, w: 6, h: 7.5, color: "accent", shape: "parallelogram", gradient: g }] });
    const html = renderToStaticMarkup(createElement(SlideCard, {
      slide: { layout: layout.name, placeholders: [] }, slideIndex: 0, layout, masterBgColor: "FFFFFF", scale: 50, isActive: false, onClick: () => {},
    } as never));
    expect(html).toMatch(/clip-path:polygon\([^)]*%[^)]*\);background-image:linear-gradient\(90deg/);
  });
});
