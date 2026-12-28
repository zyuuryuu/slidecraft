/**
 * panel-heads.test.tsx — 並んだ箱の見出しが長いとき: 1 行に入るまで同じ大きさに少し縮め、入らなければ枠を高くして本文を下げる。
 * あわせて、箱の見出しが題名より大きくならないことと、題名の最後の 1〜2 文字だけが次の行に落ちないことを、同梱 6 本で確かめる。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { loadTemplate, type LayoutInfo } from "../src/engine/template-loader";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { drawnText } from "../src/engine/drawn-text";
import { boundParagraphs } from "../src/engine/panel-fit";
import { insetHeightIn } from "../src/engine/text-insets";
import { LINE_HEIGHT, slideRoleContent } from "../src/engine/title-fit";
import { estTextWidth } from "../src/engine/draw-target";
import { parseMd } from "../src/engine/md-parser";
import { generatePptx } from "../src/engine/placeholder-filler";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const cells = (marks: string[], heads: string[]) => heads.map((h, i) => `<!-- ${marks[i % marks.length]} -->\n### ${h}\n- 短い説明`).join("\n\n");
const page = (name: string, body: string, title = "題名") => parseMd(`<!-- slide: ${name} -->\n# ${title}\n\n${body}`).slides[0];
const LAYOUTS: Array<[string, string[], number, RegExp, RegExp]> = [
  ["Summary.3Block.Equal", ["card"], 3, /^CardHeading/, /^CardBody/],
  ["Process.3Step.Sequential", ["step"], 3, /^StepName/, /^Step\d/],
  ["Compare.2Option.Versus", ["before", "after"], 2, /^OptionLabel/, /^OptionContent/],
];
const row = (l: LayoutInfo, re: RegExp) => l.placeholders.filter((p) => re.test(p.name));
const widthChars = (p: { style: { w: number; fontSize: number } }) => Math.floor((p.style.w * 72) / p.style.fontSize);
/** `n` 文字の見出し。「と」の後で折れる。 */
const heading = (n: number) => { const s = "確認の手順と記録の様式と運用の担当と期限の一覧と費用の内訳と効果の測定と".repeat(4); return s.slice(0, n - 1) + "表"; };

describe.each(FILES)("%s", (file) => {
  const bytes = new Uint8Array(readFileSync(resolve(DIR, file)));

  it.each(LAYOUTS)("%s: 長い見出しは、1 行に入るか、枠と本文の位置がその行の数に合う", async (name, marks, count, headRe, bodyRe) => {
    const t = await loadTemplate(bytes);
    const raw = t.layouts.find((l) => l.name === name);
    if (!raw) return;
    const base = row(raw, headRe)[0];
    const fit = widthChars(base);
    const drawnWith = (n: number) => { const slide = page(name, cells(marks, ["短い", heading(n), "短い見出し"].slice(0, count))); return { slide, layout: findSlideLayout(t, slide, name)! }; };

    const near = drawnWith(fit + 1); // 1 文字だけ入らない
    const heads = row(near.layout, headRe);
    expect(new Set(heads.map((p) => p.style.fontSize)).size).toBe(1);
    expect(heads[0].style.fontSize).toBeLessThan(base.style.fontSize);
    expect(heads[0].style.fontSize).toBeGreaterThanOrEqual(base.style.fontSize * 0.85);

    for (const { slide, layout } of [near, drawnWith(Math.floor(fit * 1.6))]) {
      const text = boundParagraphs(slide, layout);
      const hs = row(layout, headRe), bs = row(layout, bodyRe);
      const lines = Math.max(...hs.map((p) => text.get(p.idx)![0].segments.reduce((k, s) => k + s.text.split("\n").length - 1, 1)));
      expect(lines).toBe(layout === near.layout ? 1 : 2);
      expect(hs[0].style.fontSize).toBeGreaterThanOrEqual(bs[0].style.fontSize);
      expect(new Set(bs.map((p) => p.style.y.toFixed(4))).size).toBe(1);
      for (const [i, h] of hs.entries()) {
        const textH = (lines * h.style.fontSize * LINE_HEIGHT) / 72;
        if (lines > 1) expect(h.style.h + 0.001).toBeGreaterThanOrEqual(textH + insetHeightIn(h.style));
        expect(bs[i].style.y + 0.001).toBeGreaterThanOrEqual(Math.max(h.style.y + h.style.h, h.style.y + textH + insetHeightIn(h.style) / 2));
      }
    }
  });

  it("縮めた見出しの大きさを、書き出しが見出しの文字に書く", async () => {
    const t = await loadTemplate(bytes);
    const name = "Process.3Step.Sequential";
    const slide = page(name, cells(["step"], ["短い", heading(widthChars(row(t.layouts.find((l) => l.name === name)!, /^StepName/)[0]) + 1), "短い見出し"]));
    const pt = row(findSlideLayout(t, slide, name)!, /^StepName/)[0].style.fontSize;
    const xml = await (await JSZip.loadAsync(await generatePptx({ slides: [slide] } as Parameters<typeof generatePptx>[0], t))).file("ppt/slides/slide1.xml")!.async("string");
    expect(xml.slice(0, xml.indexOf("確認の手順")).match(/ sz="(\d+)"/g)!.pop()).toBe(` sz="${pt * 100}"`);
  });

  it("箱の見出しは、ページの題名より大きくならない", async () => {
    const t = await loadTemplate(bytes);
    for (const [name, marks, count, headRe] of LAYOUTS) {
      const raw = t.layouts.find((l) => l.name === name);
      if (!raw) continue;
      const layout = findSlideLayout(t, page(name, cells(marks, ["前", "後", "次"].slice(0, count))), name)!;
      const title = raw.placeholders.find((p) => p.name === "SlideTitle.Header")!.style.fontSize;
      for (const p of [...row(raw, headRe), ...row(layout, headRe)]) expect(p.style.fontSize).toBeLessThanOrEqual(title);
    }
  });

  it("長い題名が縮んだページでも、箱の見出しは題名より大きくならない", async () => {
    const t = await loadTemplate(bytes);
    const [name, marks, count, headRe] = LAYOUTS[2];
    const slide = page(name, cells(marks, ["前", "後"].slice(0, count)), "作業が遅れる原因は、集品の歩行・入荷の集中・指示の紙運用の 3 つに分かれる");
    const layout = findSlideLayout(t, slide, name)!;
    const title = layout.placeholders.find((p) => p.name === "SlideTitle.Header")!;
    const titlePt = drawnText(slide, slideRoleContent(slide, "title")!, title).titlePt ?? title.style.fontSize;
    for (const p of row(layout, headRe)) expect(p.style.fontSize).toBeLessThanOrEqual(titlePt);
  });

  it("見出しと本文の間は、比較・手順・カードで同じ", async () => {
    const t = await loadTemplate(bytes);
    const gaps = LAYOUTS.flatMap(([name, marks, count, headRe, bodyRe]) => {
      const layout = t.layouts.some((l) => l.name === name) ? findSlideLayout(t, page(name, cells(marks, ["前", "後", "次"].slice(0, count))), name)! : undefined;
      if (!layout) return [];
      const h = row(layout, headRe)[0].style, b = row(layout, bodyRe)[0].style;
      return [((b.y - h.y) * 72 - h.fontSize * LINE_HEIGHT).toFixed(1)];
    });
    expect(new Set(gaps).size).toBe(1);
  });

  it.each([
    "作業が遅れる原因は、集品の歩行・入荷の集中・指示の紙運用の 3 つに分かれる",
    "3 つの案は費用・効果・期間で一長一短があり、段階導入が条件をもっとも満たす",
    "売上で7億円、費用で5億円、計12億円の改善を見込む",
    "売上は12%増え、費用は8%減り、利益は3億円から5億円へ伸びて、来年度は6億円を見込む",
  ])("題名「%s」の最後の行は 1〜2 文字だけにならない", async (title) => {
    const t = await loadTemplate(bytes);
    const slide = page("Content.1Body.Single", "- 本文", title);
    const ph = findSlideLayout(t, slide, "Content.1Body.Single")!.placeholders.find((p) => p.name === "SlideTitle.Header")!;
    const lines = drawnText(slide, slideRoleContent(slide, "title")!, ph).paragraphs[0].segments.map((s) => s.text).join("").split("\n");
    for (const l of lines) expect([...l].length).toBeGreaterThan(2);
    expect(lines.at(-1)).toMatch(/(分かれる|満たす|見込む)$/);
    // 1 行のままの題名も、日本語と英数字の間にすき間（全角の 1/4）を足すソフトで入る
    const pt = drawnText(slide, slideRoleContent(slide, "title")!, ph).titlePt ?? ph.style.fontSize;
    for (const l of lines) {
      const borders = l.match(/(?<=[ぁ-ヺー一-鿿])(?=[0-9])|(?<=[0-9%])(?=[ぁ-ヺー一-鿿])/g)?.length ?? 0;
      expect(estTextWidth(l, pt) + borders * 0.25 * pt, l).toBeLessThanOrEqual(ph.style.w * 72);
    }
    expect(lines.join("\n")).not.toContain("入荷の\n集中");
  });
});
