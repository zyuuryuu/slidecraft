/**
 * kpi-one-line.test.tsx — KPI の値は 1 行で読ませる数字。見積りでは 1 行に収まっても、幅に余裕が無いと、開くソフトの
 * 字間や代替書体で「420時 / 間」と折れて下のラベルに重なる。余裕の無い値の枠だけ、折り返さない指定を書く。
 *  - 書き出しの `<a:bodyPr wrap="none">` とプレビューの nowrap は同じ判定（GroupOverlay.oneLine・R8）。
 *  - 余裕のある値・もともと 2 行要る長い値・KPI 以外は変えない（長い値は今まで通り折れて kpi-value-overflow が出る）。
 */
import { createElement } from "react";
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { parseMd } from "../src/engine/md-parser";
import { autoSelectLayout, loadTemplate } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { generatePptx } from "../src/engine/placeholder-filler";
import { withNoWrap } from "../src/engine/group-overlay";
import { isTightLine } from "../src/engine/title-fit";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { SlideCard } from "../src/components/SlidePreview";

const DIR = resolve(__dirname, "../public/templates/slide");
const BUNDLED = readdirSync(DIR).filter((f) => f.endsWith(".pptx"));
const kpi = (value: string) => `# 三つの効果\n\n<!-- kpi -->\n### 作業\n${value}\n\n<!-- kpi -->\n### 部署\n9\n\n<!-- kpi -->\n### 資料\n7件\n`;

async function draw(file: string, md: string) {
  const tpl = await loadTemplate(readFileSync(resolve(DIR, file)));
  const deck = parseMd(md);
  const catalog = buildCatalog(tpl);
  const zip = await JSZip.loadAsync(await generatePptx(deck, tpl));
  const xml = await zip.file("ppt/slides/slide1.xml")!.async("string");
  const layout = findSlideLayout(tpl, deck.slides[0], autoSelectLayout(deck.slides[0], 0, 1, catalog));
  const html = renderToStaticMarkup(createElement(SlideCard, { slide: deck.slides[0], slideIndex: 0, layout, scale: 60, isActive: false, selected: false, onClick: () => {} }));
  const noWrap = (xml.match(/<p:sp>[\s\S]*?<\/p:sp>/g) ?? []).filter((sp) => /<a:bodyPr\b[^>]*wrap="none"/.test(sp))
    .map((sp) => [...sp.matchAll(/<a:t>([^<]*)/g)].map((m) => m[1]).join(""));
  return { noWrap, html, issues: diagnoseDeck(deck, catalog, tpl.layouts).filter((i) => i.id === "kpi-value-overflow") };
}

describe("KPI の値を 1 行に保つ", () => {
  it.each(BUNDLED)("%s: 余裕の無い値だけ、書き出しもプレビューも折り返さない", async (file) => {
    const value = file.includes("公文書") ? "1,420時間" : "420時間"; // 配布資料の数値は小さく、420時間には余裕がある
    const { noWrap, html, issues } = await draw(file, kpi(value));
    expect(noWrap).toEqual([value]);
    expect(html.match(/white-space:nowrap/g) ?? []).toHaveLength(1);
    expect(issues).toEqual([]);
  });

  it.each(BUNDLED)("%s: 1 行に入らない長い値は今まで通り折れて、知らせが出る", async (file) => {
    const { noWrap, html, issues } = await draw(file, kpi("1,234,567,890 円の削減"));
    expect(noWrap).toEqual([]);
    expect(html).not.toContain("white-space:nowrap");
    expect(issues).toHaveLength(1);
  });

  it("判定: 見積りで 1 行・幅の 75% を超える・段落 1 つ", () => {
    const at = (text: string, w: number) => isTightLine([{ segments: [{ text }] }], { w, h: 1, fontSize: 36 });
    expect(at("効果", 1.3)).toBe(true); // 1.0in / 内側 1.1in
    expect(at("効果", 2)).toBe(false); // 1.0in / 1.8in
    expect(at("効果", 1.1)).toBe(false); // 入らない → 折れる
    expect(isTightLine([], { w: 1, h: 1, fontSize: 36 })).toBe(false);
  });

  it("wrap を書き換えても、ほかの指定と autofit は残る", () => {
    expect(withNoWrap('<a:bodyPr wrap="square" anchor="b"><a:normAutofit/></a:bodyPr>', "l")).toBe('<a:bodyPr anchor="b" wrap="none"><a:normAutofit/></a:bodyPr>');
    expect(withNoWrap("<a:bodyPr/>", "l")).toBe('<a:bodyPr wrap="none"/>');
    // 中央揃えは左右の余白を幅に回す（LibreOffice は枠の wrap="none" を読まない）。文字の位置は変わらない。
    expect(withNoWrap('<a:bodyPr lIns="91440" tIns="5"/>', "ctr")).toBe('<a:bodyPr tIns="5" wrap="none" lIns="0" rIns="0"/>');
  });
});
