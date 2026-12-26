/**
 * deco-corner-radius-1028.test.ts — #1028: 装飾の角の丸みを、書き出しとプレビューの両方で設計した半径にする。
 * 書き出しは <a:gd name="adj">（短い辺に対する割合・10 万分率）で書き、読み戻しは同じ値から半径を求める（R8）。
 */
import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { writeTemplate, MIDNIGHT_PALETTE } from "../src/engine/template-writer";
import { BUILTIN_LAYOUTS, type LayoutDef } from "../src/engine/template-layout-library";
import { loadTemplate } from "../src/engine/template-loader";
import { PRESET_ARTIFACTS } from "../scripts/gen-preset-templates";
import { presetToSpec, writePresetTemplate } from "../src/engine/template-presets";

const def = (decos: LayoutDef["decos"]): LayoutDef => ({ ...BUILTIN_LAYOUTS[0], decos });
const write = (d: LayoutDef) => writeTemplate({ name: "x", fonts: { major: "Arial", minor: "Arial" }, palette: { ...MIDNIGHT_PALETTE }, layouts: [d] });
const LAYOUT1 = "ppt/slideLayouts/slideLayout1.xml";

describe("#1028 角の丸み", () => {
  it("書いた半径が読み戻しで同じになる（大きすぎる値は短い辺の半分まで）", async () => {
    const tpl = await loadTemplate(await write(def([
      { x: 1, y: 1, w: 6, h: 3, color: "accent", radius: 0.12 },
      { x: 1, y: 5, w: 4, h: 0.4, color: "accent", radius: 0.9 },
      { x: 8, y: 1, w: 1, h: 1, color: "accent" },
    ])));
    const r = tpl.layouts[0].decorations.map((d) => d.radius);
    expect(r[0]).toBeCloseTo(0.12, 3);
    expect(r[1]).toBeCloseTo(0.2, 3);
    expect(r[2]).toBeUndefined();
  });

  it("調整値の無い角丸は、図形の既定（短い辺の 16.667%）で読む", async () => {
    const zip = await JSZip.loadAsync(await write(def([{ x: 1, y: 1, w: 6, h: 3, color: "accent", radius: 0.12 }])));
    const xml = await zip.file(LAYOUT1)!.async("string");
    zip.file(LAYOUT1, xml.replace(/<a:avLst><a:gd name="adj"[^>]*\/><\/a:avLst>/, "<a:avLst/>"));
    const tpl = await loadTemplate(await zip.generateAsync({ type: "uint8array" }));
    expect(tpl.layouts[0].decorations[0].radius).toBeCloseTo(0.5, 3);
  });

  it("同梱テンプレのカードは、どれも設計値と同じ半径で読める", async () => {
    let cards = 0;
    for (const { preset } of PRESET_ARTIFACTS) {
      const tpl = await loadTemplate(await writePresetTemplate(preset));
      presetToSpec(preset).layouts!.forEach((l, i) => {
        const want = (l.decos ?? []).filter((d) => d.radius).map((d) => d.radius!);
        const got = tpl.layouts[i].decorations.filter((d) => d.radius).map((d) => d.radius!);
        expect(got.length, l.name).toBe(want.length);
        got.forEach((g, k) => expect(g, l.name).toBeCloseTo(want[k], 3));
        cards += want.length;
      });
    }
    expect(cards).toBeGreaterThan(20);
  });
});
