/**
 * adjust-fonts-masters-1131.test.ts — #1131: テンプレ調整の書体の置き換えを、2 つ目以降のスライドマスターのテーマにも効かせる。
 *
 * 見本は velis（実物・CC0・マスター 2 つ。theme1 は見出し・本文とも Arial、theme2 は Calibri Light／Calibri）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { adjustTemplate, fontsLinked, readThemeFontSlots, recipeFor, type FontScope } from "../src/engine/template-adjust";
import { loadTemplate } from "../src/engine/template-loader";

const DIR = resolve(__dirname, "fixtures/templates");
const VELIS = readFileSync(resolve(DIR, "lrk-slides-velis_CC0.pptx"));
const SIZE = { title: 1, body: 1, other: 1 };
const part = async (bytes: Uint8Array, path: string) => (await JSZip.loadAsync(bytes)).file(path)!.async("string");
async function edited(change: (zip: JSZip) => void | Promise<void>): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(VELIS);
  await change(zip);
  return zip.generateAsync({ type: "uint8array" });
}
/** Theme fonts as loaded: the primary master's, then the second one's. */
async function loaded(bytes: Uint8Array) {
  const t = await loadTemplate(bytes);
  return [t.themeFonts, t.layouts.find((l) => l.master)!.master!.themeFonts];
}
/** velis whose first theme has separate heading and body fonts (Georgia / Verdana). */
const separate = () => edited(async (zip) => {
  const f = "ppt/theme/theme1.xml";
  const before = await zip.file(f)!.async("string");
  const after = before.replace(/(<a:majorFont>\s*<a:latin typeface=")Arial/, "$1Georgia").replace(/(<a:minorFont>\s*<a:latin typeface=")Arial/, "$1Verdana");
  expect(after).toContain("Georgia");
  expect(after).toContain("Verdana");
  zip.file(f, after);
});

describe("#1131 書体の置き換えは全部のマスターに効く", () => {
  it.each<FontScope>(["theme", "theme+inline"])("画面で選んだ書体が、どちらのマスターのテーマにも入る（対象: %s）", async (scope) => {
    const slots = await readThemeFontSlots(VELIS);
    const out = await adjustTemplate(VELIS, recipeFor(slots, { heading: "Meiryo", body: "", scope, scale: SIZE }));
    for (const f of await loaded(out)) expect([f.majorLatin, f.minorLatin]).toEqual(["Meiryo", "Meiryo"]);
    expect(await part(out, "ppt/theme/theme2.xml")).toContain('<a:font script="Jpan" typeface="Meiryo"/>');
  });

  it("見出しと本文が別の書体なら、どのマスターでも見出しだけ・本文だけを替えられる", async () => {
    const src = await separate();
    const slots = await readThemeFontSlots(src);
    expect(fontsLinked(slots)).toBe(false);
    const out = await adjustTemplate(src, recipeFor(slots, { heading: "", body: "Meiryo", scope: "theme", scale: SIZE }));
    expect((await loaded(out)).map((f) => [f.majorLatin, f.minorLatin])).toEqual([["Georgia", "Meiryo"], ["Calibri Light", "Meiryo"]]);
  });

  it("あるマスターの見出しが、別のマスターの本文と同じ書体名なら、1 つの書体として扱う（名前では分けられない）", async () => {
    const slots = { major: { latin: "A", ea: "", jpan: "" }, minor: { latin: "B", ea: "", jpan: "" } };
    expect(fontsLinked({ ...slots, others: [{ major: { latin: "C", ea: "", jpan: "" }, minor: { latin: "D", ea: "", jpan: "" } }] })).toBe(false);
    expect(fontsLinked({ ...slots, others: [{ major: { latin: "B", ea: "", jpan: "" }, minor: { latin: "D", ea: "", jpan: "" } }] })).toBe(true);
  });

  it("名前で指定したレシピ（AI 連携）も、2 つ目のマスターのテーマに効く", async () => {
    const out = await adjustTemplate(VELIS, { fonts: { latin: [{ from: "Calibri", to: "Meiryo" }], scope: "theme" } });
    expect((await loaded(out)).map((f) => f.minorLatin)).toEqual(["Arial", "Meiryo"]);
  });

  it("スライドマスターが使わない theme（ノート用など）は触らない", async () => {
    const src = await edited(async (zip) => { zip.file("ppt/theme/theme9.xml", await zip.file("ppt/theme/theme2.xml")!.async("string")); });
    const out = await adjustTemplate(src, recipeFor(await readThemeFontSlots(src), { heading: "Meiryo", body: "", scope: "theme", scale: SIZE }));
    expect(await part(out, "ppt/theme/theme9.xml")).toBe(await part(src, "ppt/theme/theme9.xml"));
  });

  it("マスターが 1 つのテンプレートでは、読み取る書体の形が変わらない", async () => {
    const slots = await readThemeFontSlots(readFileSync(resolve(DIR, "Midnight_Executive_30_TemplateOnly.pptx")));
    expect(Object.keys(slots)).toEqual(["major", "minor"]);
  });
});
