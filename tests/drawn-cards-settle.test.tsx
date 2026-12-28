/**
 * Cards drawn on a template without a layout for them, with little text: the text of a comparison, KPIs or steps grows
 * up to 1.25 times where the template's title leaves room for it, and the rest of the room goes between the texts.
 */
import { describe, expect, it } from "vitest";
import { parseMd } from "../src/engine/md-parser";
import { drawnSlide } from "../src/engine/group-draw";
import { wrapToWidth } from "../src/engine/draw-target";
import { planLayoutBlock } from "../src/engine/layout-block-paint";
import { wholeWords } from "../src/engine/layout-block-lines";
import { withTableSigns } from "../src/engine/real-bold";
import type { LayoutInfo } from "../src/engine/template-loader";

const deck = (kind: string, text = "回収まで 14か月") => `# 表紙\n\n---\n\n# 3つの案\n\n${["一斉", "順番に", "今のまま"].map((h) => `<!-- ${kind} -->\n### ${h}\n- ${text}\n- 教育が要る`).join("\n\n")}\n`;
const onTitle = (titlePt: number) => ({
  index: 1, name: "タイトルとコンテンツ", decorations: [], images: [], staticTexts: [],
  placeholders: [["0", "title", 0.4, 0.85, titlePt], ["1", "body", 1.6, 4.95, 20]].map(([idx, type, y, h, fontSize]) => ({ idx, type, name: type, shapeXml: "", style: { x: 0.7, y, w: 11.93, h, fontSize, fontColor: "000000" } })),
}) as unknown as LayoutInfo;
const drawn = (md: string, titlePt: number) => drawnSlide(parseMd(md).slides[1], onTitle(titlePt)).code!.content;
const sizes = (html: string) => new Set([...html.matchAll(/font-size:([\w.-]+)/g)].map((m) => m[1]));

describe("drawn cards with little text", () => {
  it.each(["compare", "step"])("%s: the text is 1.25 times as large under a large title", (kind) => {
    const s = sizes(drawn(deck(kind), 40));
    expect(s.has("1.5em")).toBe(true); // headings 1.25 → 1.5 of the body text
    expect(s.has("large")).toBe(true); // text 1 → 1.25
  });

  it("the headings never come near the title's size: a 28pt title leaves the text as it is", () => {
    for (const kind of ["compare", "step"]) expect([...sizes(drawn(deck(kind), 28))].sort()).toEqual(["large", "medium"]);
  });

  it("plain cards, text that would wrap more, and nested bullets keep their size", () => {
    expect(sizes(drawn(deck("card"), 40)).has("1.5em")).toBe(false);
    expect(sizes(drawn(deck("compare", "初期の費用は約六千万円"), 40)).has("1.5em")).toBe(false);
    expect(sizes(drawn(deck("compare", "一つ目\n  - 内訳"), 40)).has("1.5em")).toBe(false);
  });

  it("the room goes between the texts", () => {
    expect(drawn(deck("card"), 28)).toMatch(/padding:32px 20px; [^"]*gap:22px/);
    const long = Array.from({ length: 7 }, (_, i) => `- 項目${i}の説明をここに書いておく`).join("\n");
    expect(drawn(deck("card").replaceAll("- 教育が要る", long), 28)).not.toContain("gap:22px");
  });
});

describe("lines and signs", () => {
  it("a compound is not split when the last word can stand alone", () => {
    expect(wholeWords("先行拠点から応援", ["先行拠点から応", "援"], 148, 20)).toEqual(["先行拠点から", "応援"]);
  });

  it("a number stays with the word it belongs to, and a word at a line's edge is not cut", () => {
    const lines = (text: string, w: number, pt: number) => wholeWords(text, wrapToWidth(text, w, pt), w, pt);
    expect(lines("写し間違いは月12件", 113, 14.4)).toEqual(["写し間違いは", "月12件"]);
    expect(lines("投資の回収は4年。撤退の目安は2年目の稼働60%", 296, 14.4)).toEqual(["投資の回収は4年。撤退の目安は2年目の", "稼働60%"]);
    expect(lines("平均6%の値上げ。数量は2%減", 199, 16)).toEqual(["平均6%の値上げ。", "数量は2%減"]);
    // 「平均6%の値上げ。」 fills the line to its last point, and PowerPoint's wider digits push 「げ。」 down
    const { laid } = planLayoutBlock(`<div style="width:199px"><p>平均6%の値上げ。数量は2%減</p></div>`, { x: 0, y: 0, w: 5, h: 3 }, { basePt: 18, checkContrast: false });
    expect(laid.kids[0].kids[0].lines).toEqual(["平均6%の", "値上げ。", "数量は2%減"]);
  });

  it("「テンプレートのまま」 is cut before 「まま」, not inside it, when no other two lines fit", () => {
    expect(wholeWords("会社のテンプレートのまま仕上がります。", ["会社のテンプレートのま", "ま仕上がります。"], 230, 20)).toEqual(["会社のテンプレートの", "まま仕上がります。"]);
  });

  it("the minus of a number in a table cell is written in a face whose minus is as strong as its digits", () => {
    const run = (t: string) => `<a:r><a:rPr sz="2000" b="1"><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/></a:rPr><a:t>${t}</a:t></a:r>`;
    const sign = `<a:r><a:rPr sz="2000" b="1"><a:latin typeface="Arial"/><a:ea typeface="Arial"/></a:rPr><a:t>−</a:t></a:r>`;
    expect(withTableSigns(`<a:tbl>${run("−2.2")}${run("差")}</a:tbl>`, "Yu Gothic")).toBe(`<a:tbl>${sign}${run("2.2")}${run("差")}</a:tbl>`);
    const thin = run("−0.1").replace(' b="1"', "");
    expect(withTableSigns(`<a:tbl>${thin}</a:tbl>`, "Yu Gothic Medium")).toContain('typeface="Arial"/></a:rPr><a:t>−<');
    // Yu Gothic's regular weight: Arial's sign would be heavier than the digits, so its own is kept and drawn closer
    const own = withTableSigns(`<a:tbl>${thin}</a:tbl>`, "Yu Gothic");
    expect(own).not.toContain("Arial");
    expect(own).toContain('<a:rPr spc="-320" sz="2000">');
    for (const [xml, face] of [[run("−2.2"), "Yu Gothic"], [`<a:tbl>${run("−2.2")}</a:tbl>`, "Meiryo"]]) expect(withTableSigns(xml, face)).toBe(xml);
  });
});
