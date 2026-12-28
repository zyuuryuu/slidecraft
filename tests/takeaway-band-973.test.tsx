/**
 * takeaway-band-973.test.tsx — #973: 表や図だけのスライドで、専用枠の無いテンプレでも `Takeaway:` の行が残る。
 * 図表の上に太字の 1 行として描き、その分だけ図表の枠を縮める（重ねない）。PPTX・プレビュー・診断は同じ計画を読む（R8）。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTemplate, autoSelectLayout, findLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { figureRegions } from "../src/engine/visual-placement";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { generatePptx } from "../src/engine/placeholder-filler";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { SlideCard } from "../src/components/SlidePreview";

const FIX = resolve(__dirname, "fixtures/templates/技術報告_スタンダード水色_旧手作り_TemplateOnly.pptx"); // 結論の枠が無い
const BUNDLED = resolve(__dirname, "../public/templates/slide/技術報告_スタンダード水色_TemplateOnly.pptx"); // 枠がある
const LINE = "B案なら8か月で初期費用を回収できる";
const TABLE = "| 項目 | A案 | B案 |\n|---|---|---|\n| 費用 | 100 | 120 |\n| 期間 | 6 | 4 |";
const FLOW = "```mermaid\nflowchart TB\n  A[受付] --> B[審査] --> C[承認] --> D[通知]\n```";
const PNG = "![図](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==)";
const deckOf = (body: string) => parseMd(`# 表紙\n\n---\n\n# 比較\n\n${body}\n\nTakeaway: ${LINE}\n\n---\n\n# 次\n\n- a`);

let tpl: TemplateData;
let bundled: TemplateData;
beforeAll(async () => { [tpl, bundled] = await Promise.all([FIX, BUNDLED].map((p) => loadTemplate(readFileSync(p)))); });

const EMU = 914400;
const boxOf = (xml: string) => {
  const m = /<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/.exec(xml)!;
  return { x: +m[1] / EMU, y: +m[2] / EMU, w: +m[3] / EMU, h: +m[4] / EMU };
};
const slide2 = async (t: TemplateData, md: string) =>
  (await JSZip.loadAsync(await generatePptx(deckOf(md), t))).file("ppt/slides/slide2.xml")!.async("string");
const html = (t: TemplateData, md: string) => {
  const deck = deckOf(md);
  const layout = findSlideLayout(t, deck.slides[1], autoSelectLayout(deck.slides[1], 1, 3, buildCatalog(t)))!;
  return renderToStaticMarkup(<SlideCard slide={deck.slides[1]} slideIndex={1} totalSlides={3} layout={layout} masterBgColor={t.masterBgColor}
    themeColors={t.themeColors} themeFonts={t.themeFonts} scale={96} exportMode />);
};

describe("#973 図表だけのスライドの Takeaway", () => {
  it("PPTX: 太字の 1 行が出て、表の枠はその下から始まり、下端は変わらない", async () => {
    const xml = await slide2(tpl, TABLE);
    const sp = xml.split("<p:sp>").find((s) => s.includes(LINE))!;
    expect(sp).toContain('b="1"');
    const line = boxOf(sp);
    const table = boxOf(xml.slice(xml.indexOf("<p:graphicFrame>")).replace(/<p:xfrm>/, ""));
    expect(table.y).toBeGreaterThanOrEqual(line.y + line.h);
    const deck = deckOf(TABLE);
    const raw = findLayout(tpl, autoSelectLayout(deck.slides[1], 1, 3, buildCatalog(tpl)))!;
    const body = figureRegions(deck.slides[1], raw.placeholders)[0].ph!.style;
    expect(line.y).toBeCloseTo(body.y, 2);
    expect(table.y + table.h).toBeLessThanOrEqual(body.y + body.h + 0.01);
  });

  it("プレビューも同じ行を同じ場所に描く", async () => {
    const out = html(tpl, TABLE);
    expect(out).toContain(LINE);
    const style = /data-field-note="true" style="([^"]*)"/.exec(out)![1];
    const line = boxOf((await slide2(tpl, TABLE)).split("<p:sp>").find((s) => s.includes(LINE))!);
    expect(parseFloat(/top:([\d.]+)%/.exec(style)![1])).toBeCloseTo((line.y / 7.5) * 100, 1);
    expect(style).toContain("font-weight:bold");
  });

  it.each([["図", FLOW], ["画像", PNG], ["表＋図", `${TABLE}\n\n${FLOW}`]])("%s でも消えず、図表と重ならない", async (_n, md) => {
    const deck = deckOf(md);
    const layout = findSlideLayout(tpl, deck.slides[1], autoSelectLayout(deck.slides[1], 1, 3, buildCatalog(tpl)))!;
    const xml = await slide2(tpl, md);
    const sps = xml.split(/(?=<p:(?:sp|pic|graphicFrame|cxnSp)>)/).slice(1);
    const line = boxOf(sps.find((s) => s.includes(LINE))!);
    for (const r of figureRegions(deck.slides[1], layout.placeholders)) if (r.ph) expect(r.ph.style.y).toBeGreaterThanOrEqual(line.y + line.h);
    if (md === FLOW) for (const s of sps.filter((s) => /<a:t>(?:受付|審査|承認|通知)/.test(s))) expect(boxOf(s).y).toBeGreaterThanOrEqual(line.y + line.h - 0.01);
    expect(html(tpl, md)).toContain(LINE);
  });

  it("診断: 消える警告ではなく field-row-rescued を 1 件", () => {
    const deck = deckOf(TABLE);
    const issues = diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).filter((d) => d.slideIndex === 1);
    expect(issues.filter((d) => d.id === "unbound-content")).toEqual([]);
    expect(issues.filter((d) => d.id === "field-row-rescued").map((d) => d.message)).toEqual([expect.stringContaining("図・表や列の外に")]);
  });

  it("Source: と両方あれば、結論は上、出典は下", async () => {
    const sps = (await slide2(tpl, `${TABLE}\n\nSource: 社内試算`)).split("<p:sp>");
    expect(boxOf(sps.find((s) => s.includes(LINE))!).y).toBeLessThan(boxOf(sps.find((s) => s.includes("社内試算"))!).y);
  });

  it("手で置いた画像の上には重ねず、従来どおり警告する", () => {
    const deck = deckOf(PNG);
    deck.slides[1].image = { ...deck.slides[1].image!, rect: { x: 0.5, y: 1, w: 12, h: 5 } };
    const issues = diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).filter((d) => d.slideIndex === 1);
    expect(issues.filter((d) => d.id === "unbound-content")).toHaveLength(1);
  });

  it("専用枠のあるテンプレ・本文のあるスライド・Takeaway の無いスライドは、レイアウトがそのまま（同じオブジェクト）", () => {
    for (const [t, md] of [[bundled, deckOf(TABLE)], [tpl, deckOf("- 本文")], [tpl, parseMd(`# 表紙\n\n---\n\n# 比較\n\n${TABLE}\n\n---\n\n# 次\n\n- a`)]] as const) {
      const name = autoSelectLayout(md.slides[1], 1, 3, buildCatalog(t));
      expect(findSlideLayout(t, md.slides[1], name)).toBe(findLayout(t, name));
    }
  });

  it("Markdown の往復で行のまま残る", () => {
    const md = serializeMd(deckOf(TABLE));
    expect(md).toContain(`Takeaway: ${LINE}`);
    expect(serializeMd(parseMd(md))).toBe(md);
  });
});
