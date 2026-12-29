/**
 * template-colors-860.test.ts — #860 テンプレの配色置換（adjustTemplate の colors）と、読みにくくなる枠の判定。
 *
 *  (a) colors が無い・同じ色・テンプレに無い色 → 入力と byte-identical
 *  (b) 同梱 6 種のアクセントを替えると、配色表・master・レイアウトに元の色とその濃淡が 1 つも残らず、
 *      読み込んだテンプレ（＝プレビューが描く色）と書き出した PPTX の色が同じになる。色以外は変わらない
 *  (c) 濃淡の範囲: グラデーションの停止色は動き、配色表の別の色・無彩色は動かない
 *  (d) 判定（組に写像を掛けた比）が、実際に作り直したテンプレから測った比と一致する（R8）
 *  (e) 候補の色はどれも警告が出ない。読めない色は「読みやすい明るさに調整」で直る
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { loadTemplate } from "../src/engine/template-loader";
import { adjustTemplate, isNoopRecipe } from "../src/engine/template-adjust";
import { colorEntries, expandColorMap, readTemplateColors, rewriteColors, shadesOf } from "../src/engine/template-colors";
import { choiceIssues, chosenColors, colorChoices, colorPairs, contrastIssues, makeReadable } from "../src/engine/template-color-check";
import { hexToOklch, oklchToHex } from "../src/engine/color-oklch";
import { generatePptx } from "../src/engine/placeholder-filler";
import { parseMd } from "../src/engine/md-parser";
import { buildCatalog } from "../src/engine/template-catalog";

const DIR = resolve(__dirname, "../public/templates/slide");
const BUNDLED = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).map((f) => [f.replace("_TemplateOnly.pptx", ""), f] as const);
const read = (f: string) => readFileSync(resolve(DIR, f));
const fixture = (f: string) => readFileSync(resolve(__dirname, "fixtures/templates", f));
const COLOR_PART = /^ppt\/(theme\/theme|slideMasters\/slideMaster|slideLayouts\/slideLayout)\d+\.xml$/;
async function parts(bytes: Uint8Array): Promise<Record<string, string>> {
  const zip = await JSZip.loadAsync(bytes);
  const out: Record<string, string> = {};
  for (const p of Object.keys(zip.files).filter((n) => /\.(xml|rels)$/.test(n)).sort()) out[p] = await zip.file(p)!.async("string");
  return out;
}
const TEAL = "00797F";

describe("(a) 色を替えないレシピは byte-identical", () => {
  it.each(BUNDLED)("%s", async (_n, file) => {
    const src = read(file);
    const accent = (await readTemplateColors(src)).slots.accent1;
    for (const recipe of [{ colors: [] }, { colors: [{ from: accent, to: `#${accent.toLowerCase()}` }] }, { colors: [{ from: "123457", to: TEAL }] }]) {
      expect(Buffer.compare(Buffer.from(await adjustTemplate(src, recipe)), src)).toBe(0);
    }
  });
  it("6 桁の 16 進でない値は黙って無視せず拒む", async () => {
    expect(() => isNoopRecipe({ colors: [{ from: "red", to: TEAL }] })).toThrow(RangeError);
    await expect(adjustTemplate(read(BUNDLED[0][1]), { colors: [{ from: TEAL, to: "#12" }] })).rejects.toThrow(RangeError);
  });
});

describe("(b) アクセントの置換が theme・レイアウト・プレビュー・PPTX にそろって効く", () => {
  it.each(BUNDLED)("%s", async (_n, file) => {
    const src = read(file);
    const colors = await readTemplateColors(src);
    const from = colors.slots.accent1;
    const old = [from, ...shadesOf(from, colors)];
    const out = await adjustTemplate(src, { colors: [{ from, to: TEAL }] });
    const [a, b] = [await parts(src), await parts(out)];
    expect(Object.keys(b)).toEqual(Object.keys(a));
    const strip = (x: string) => x.replace(/(srgbClr val=")[0-9A-Fa-f]{6}/g, "$1");
    for (const p of Object.keys(a)) {
      if (!COLOR_PART.test(p)) { expect(b[p], p).toBe(a[p]); continue; }
      expect(strip(b[p]), p).toBe(strip(a[p])); // 色の値のほかは同じ
      for (const hex of old) expect(b[p].toUpperCase().includes(`VAL="${hex}"`), `${p} に ${hex} が残る`).toBe(false);
    }
    // プレビューが使う読み込み結果: 元の色だった所がすべて新しい色になる
    const map = expandColorMap([{ from, to: TEAL }], colors);
    const recolor = (json: string) => json.replace(/[0-9A-F]{6}/g, (h) => map.get(h) ?? h);
    const view = (t: Awaited<ReturnType<typeof loadTemplate>>) => JSON.stringify([
      t.themeColors, t.masterBgColor, t.masterDecorations,
      t.layouts.map((l) => [l.background, l.backgroundGradient, l.decorations, l.placeholders.map((x) => [x.style.fontColor, x.badge])]),
    ]);
    const [before, after] = [await loadTemplate(src), await loadTemplate(out)];
    expect(view(after)).toBe(recolor(view(before)));
    expect(view(after)).not.toBe(view(before));
    // 書き出した PPTX にも元の色が残らない
    const deck = parseMd("# 表紙\n\n---\n\n# 本文\n\n- 一つ目\n- 二つ目", buildCatalog(after));
    const pptx = await parts(await generatePptx(deck, after));
    const left = Object.entries(pptx).filter(([p, x]) => /^ppt\/(slides|slideLayouts|slideMasters|theme)\//.test(p) && old.some((h) => x.toUpperCase().includes(`VAL="${h}"`)));
    expect(left.map(([p]) => p)).toEqual([]);
  });
  it("配色表の sysClr（windowText など）も置き換わる。範囲外の sysClr は触らない", () => {
    const x = '<a:clrScheme name="x"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1></a:clrScheme><a:sysClr val="windowText" lastClr="000000"/>';
    expect(rewriteColors(x, new Map([["000000", "112233"]]))).toBe('<a:clrScheme name="x"><a:dk1><a:srgbClr val="112233"/></a:dk1></a:clrScheme><a:sysClr val="windowText" lastClr="000000"/>');
  });
});

describe("(c) 濃淡の範囲", () => {
  const colors = async (part: string) => readTemplateColors(read(BUNDLED.find(([n]) => n.includes(part))![1]));
  it("Pitch: ボタンのグラデーションは動き、帯の紫・アクセント 2・灰は動かない", async () => {
    const c = await colors("Pitch");
    expect(shadesOf("C4461A", c)).toEqual(["9E3612", "C9481A", "F28A40"]);
    const map = expandColorMap([{ from: "C4461A", to: TEAL }], c);
    expect([...map.keys()].sort()).toEqual(["9E3612", "C4461A", "C9481A", "F28A40"]);
    const l = (h: string) => hexToOklch(map.get(h)!).l;
    expect(l("9E3612")).toBeLessThan(l("C4461A")); // 明暗の順が保たれる
    expect(l("F28A40")).toBeGreaterThan(l("C4461A"));
  });
  it("濃淡を個別に指定したら、その指定が勝つ", async () => {
    const map = expandColorMap([{ from: "C4461A", to: TEAL }, { from: "F28A40", to: "ABCDEF" }], await colors("Pitch"));
    expect(map.get("F28A40")).toBe("ABCDEF");
  });
  it("Midnight: 青いアクセントは紺の背景を巻き込まない", async () => {
    const c = await readTemplateColors(fixture("Midnight_Executive_30_TemplateOnly.pptx"));
    expect(shadesOf(c.slots.accent1, c)).toEqual([]);
  });
  it("OKLCH の往復で色が変わらない", () => {
    for (const h of ["C4461A", "0B6FB0", "FFFFFF", "000000", "1E1B1A", "E3A63A"]) expect(oklchToHex(hexToOklch(h))).toBe(h);
  });
});

describe("(d)(e) 読みにくくなる枠の判定と候補", () => {
  it.each(BUNDLED)("%s: 判定は作り直したテンプレの比と一致し、候補はどれも読める", async (_n, file) => {
    const src = read(file);
    const [tpl, colors] = [await loadTemplate(src), await readTemplateColors(src)];
    const choices = colorChoices(tpl, colors);
    expect(choices.fields.map((f) => f.key)).toEqual(file.includes("Pitch") ? ["accent", "panel"] : ["accent"]);
    for (const { from, candidates } of choices.fields) {
      expect(candidates.length).toBeGreaterThanOrEqual(3);
      expect(new Set(candidates).size).toBe(candidates.length);
      for (const to of candidates) expect(choiceIssues(choices, [{ from, to }]), to).toEqual([]);
      for (const to of ["FFE000", "101010", candidates[0]]) {
        const map = expandColorMap([{ from, to }], colors);
        const rebuilt = colorPairs(await loadTemplate(await adjustTemplate(src, { colors: [{ from, to }] })));
        const at = (h: string) => map.get(h) ?? h;
        expect(rebuilt).toEqual(colorPairs(tpl).map((p) => ({ ...p, text: at(p.text), under: p.under.map(at) })));
      }
    }
  });
  it("白地のテンプレで明るい黄色を選ぶと警告し、同じ色相の読める色に直せる", async () => {
    const src = read(BUNDLED.find(([n]) => n.startsWith("技術報告"))![1]);
    const choices = colorChoices(await loadTemplate(src), await readTemplateColors(src));
    const chosen = chosenColors(choices, { accent: "#ffe000" });
    const issues = choiceIssues(choices, chosen);
    expect(issues.length).toBeGreaterThan(0);
    expect(issues[0].ratio).toBeLessThan(issues[0].min);
    const fixed = makeReadable(choices, chosen)!;
    expect(choiceIssues(choices, fixed)).toEqual([]);
    expect(Math.abs(hexToOklch(fixed[0].to).h - hexToOklch("FFE000").h)).toBeLessThan(15);
  });
  it("入力の途中・元と同じ色はレシピに入らない", async () => {
    const src = read(BUNDLED.find(([n]) => n.includes("Pitch"))![1]);
    const c = colorChoices(await loadTemplate(src), await readTemplateColors(src));
    expect(chosenColors(c, { accent: "#12", panel: "#5b1f3a" })).toEqual([]);
    expect(chosenColors(undefined, { accent: "#123456" })).toEqual([]);
    expect(colorEntries(chosenColors(c, { accent: " 123456 " }))).toEqual(new Map([["C4461A", "123456"]]));
  });
  it("元から基準に届かない枠は、悪くならない限り警告しない", () => {
    const pair = { layout: "L", frame: "F", text: "888888", under: ["999999"], min: 4.5 };
    expect(contrastIssues([pair], new Map([["999999", "FFFFFF"]]))).toEqual([]);
    expect(contrastIssues([pair], new Map([["999999", "8A8A8A"]]))).toHaveLength(1);
  });
});
