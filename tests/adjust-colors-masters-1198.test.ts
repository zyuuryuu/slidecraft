/**
 * adjust-colors-masters-1198.test.ts — #1198: テンプレ調整のアクセント色を、2 つ目以降のスライドマスターにも効かせる。
 *
 * 見本は velis（実物・CC0・マスター 2 つ）の、2 つ目のマスターの配色表を書き換えたもの。1 つ目のアクセントは 005C69。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { adjustTemplate } from "../src/engine/template-adjust";
import { chosenColors, colorChoices, makeReadable } from "../src/engine/template-color-check";
import { readTemplateColors, shadesOf } from "../src/engine/template-colors";
import { loadTemplate } from "../src/engine/template-loader";

const DIR = resolve(__dirname, "fixtures/templates");
const VELIS = readFileSync(resolve(DIR, "lrk-slides-velis_CC0.pptx"));
const FIRST = "005C69";
const NEW = "7A1FA2";

async function secondTheme(slots: Record<string, string>): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(VELIS);
  const f = "ppt/theme/theme2.xml";
  let xml = await zip.file(f)!.async("string");
  for (const [k, hex] of Object.entries(slots)) {
    const next = xml.replace(new RegExp(`<a:${k}>[\\s\\S]*?</a:${k}>`), `<a:${k}><a:srgbClr val="${hex}"/></a:${k}>`);
    expect(next, k).not.toBe(xml);
    xml = next;
  }
  zip.file(f, xml);
  return zip.generateAsync({ type: "uint8array" });
}
const choicesOf = async (bytes: Uint8Array) => colorChoices(await loadTemplate(bytes), await readTemplateColors(bytes));
/** Theme colours as loaded: the primary master's, then the second one's. */
async function loaded(bytes: Uint8Array) {
  const t = await loadTemplate(bytes);
  return [t.themeColors, t.layouts.find((l) => l.master)!.master!.themeColors];
}

describe("#1198 アクセント色は全部のマスターに効く", () => {
  it("画面で選んだアクセント色が、色の違う 2 つ目のマスターにも入る", async () => {
    const src = await secondTheme({ accent1: "C00000" });
    const c = await choicesOf(src);
    expect(c.fields.find((f) => f.key === "accent")!.from).toBe(FIRST); // 画面に出すのは 1 つ目の色のまま
    const out = await adjustTemplate(src, { colors: chosenColors(c, { accent: NEW }) });
    expect((await loaded(out)).map((x) => x.accent1)).toEqual([NEW, NEW]);
  });

  it("2 つ目のマスターのアクセントが、どこかの配色表で別の役も持つ色なら替えない（文字や背景の色を巻き込まない）", async () => {
    for (const role of ["dk1", "accent2"]) {
      const src = await secondTheme({ accent1: "123456", [role]: "123456" });
      expect(chosenColors(await choicesOf(src), { accent: NEW }), role).toEqual([{ from: FIRST, to: NEW }]);
    }
    const src = await secondTheme({ accent1: (await loadTemplate(VELIS)).themeColors.accent2 }); // 1 つ目のマスターの accent2
    expect(chosenColors(await choicesOf(src), { accent: NEW })).toEqual([{ from: FIRST, to: NEW }]);
  });

  it("「読みやすい明るさに調整」は、全部のマスターのアクセントを同じ色にする", async () => {
    const c = await choicesOf(await secondTheme({ accent1: "C00000" }));
    const pairs = [{ layout: "L", frame: "F", text: "FFFFFF", under: ["C00000"], min: 4.5 }];
    const fixed = makeReadable({ ...c, pairs }, chosenColors(c, { accent: "FFE0B2" }))!;
    expect(fixed.map((e) => e.from)).toEqual([FIRST, "C00000"]);
    expect(fixed[0].to).toBe(fixed[1].to);
    expect(fixed[0].to).not.toBe("FFE0B2");
  });

  it("2 つ目のマスターの配色表の色は、1 つ目の色の濃淡とみなさない", () => {
    const colors = { slots: { accent1: "1F6FEB" }, literals: new Set(["2A7BF5"]) };
    expect(shadesOf("1F6FEB", colors)).toEqual(["2A7BF5"]);
    expect(shadesOf("1F6FEB", { ...colors, others: [{ accent2: "2A7BF5" }] })).toEqual([]);
  });

  it("マスターが 1 つのテンプレートでは、読み取る色と欄の形が変わらない", async () => {
    const one = readFileSync(resolve(DIR, "Midnight_Executive_30_TemplateOnly.pptx"));
    expect(Object.keys(await readTemplateColors(one))).toEqual(["slots", "literals"]);
    for (const f of (await choicesOf(one)).fields) expect(Object.keys(f)).toEqual(["key", "from", "candidates"]);
  });
});
