/**
 * subtitle-without-box-1110.test.tsx — #1110 / #128: 副題の枠が無いレイアウトでも、題名の下の副題が消えない。
 * 本文や図があるページは内容の上に 1 行で描き、その分だけ下の枠を縮める。ほかに何も無いページは空いた枠に入れる。
 * PPTX・プレビュー・診断は同じ計画を読む（R8）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTemplate, autoSelectLayout, findLayout } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { arrangedLayout } from "../src/engine/body-arrange-layout";
import { slideBindingPlan } from "../src/engine/group-binding";
import { figureRegions } from "../src/engine/visual-placement";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { generatePptx } from "../src/engine/placeholder-filler";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { SlideCard } from "../src/components/SlidePreview";

const FIX = resolve(__dirname, "fixtures/templates");
const STANDARD = "Twin_Bunka93897601_TemplateOnly.pptx"; // Office 標準の構成（本文ページに副題の枠が無い）
const VELIS = "lrk-slides-velis_CC0.pptx";
const LEGACY = "Dirty_Legacy43_TemplateOnly.pptx"; // 表紙の副題の枠に型が無い（#128）
const HANDMADE = "技術報告_スタンダード水色_旧手作り_TemplateOnly.pptx"; // カードの上に細い見出しの枠・章扉の枠は番号用
const EXECUTIVE = "../../../public/templates/slide/エグゼクティブ_Executive_TemplateOnly.pptx";
const LINE = "直近 12 か月の集計より";
const BULLETS = "- 売上は計画を上回った\n- 費用は横ばい";
const TABLE = "| 項目 | A案 | B案 |\n|---|---|---|\n| 費用 | 100 | 120 |\n| 期間 | 6 | 4 |";
const FLOW = "```mermaid\nflowchart TB\n  A[受付] --> B[審査] --> C[承認] --> D[通知]\n```";

const EMU = 914400;
const boxOf = (xml: string) => {
  const m = /<a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"/.exec(xml)!;
  return { x: +m[1] / EMU, y: +m[2] / EMU, w: +m[3] / EMU, h: +m[4] / EMU };
};
/** `body` を 2 枚目（cover なら 1 枚目）に置いた資料を、画面と書き出しと同じ道で組む。 */
async function page(file: string, body: string, cover = false) {
  const tpl = await loadTemplate(readFileSync(resolve(FIX, file)));
  const catalog = buildCatalog(tpl);
  const deck = parseMd(cover ? `${body}\n\n---\n\n# 本文\n\n- a` : `# 表紙\n\n---\n\n${body}\n\n---\n\n# 次\n\n- a`);
  const at = cover ? 0 : 1;
  const slide = deck.slides[at];
  const raw = findLayout(tpl, autoSelectLayout(slide, at, deck.slides.length, catalog))!;
  const layout = arrangedLayout(slide, raw);
  const xml = await (await JSZip.loadAsync(await generatePptx(deck, tpl))).file(`ppt/slides/slide${at + 1}.xml`)!.async("string");
  const html = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={at} totalSlides={deck.slides.length} layout={layout} masterBgColor={tpl.masterBgColor}
    themeColors={tpl.themeColors} themeFonts={tpl.themeFonts} scale={96} exportMode />);
  const issues = diagnoseDeck(deck, catalog, tpl.layouts).filter((d) => d.slideIndex === at);
  return { deck, slide, raw, layout, xml, html, issues, shapes: xml.split(/(?=<p:(?:sp|pic|graphicFrame|cxnSp)>)/).slice(1) };
}

describe.each([STANDARD, LEGACY])("#1110 本文ページの副題（%s）", (file) => {
  it.each([["箇条書き", BULLETS], ["表だけ", TABLE], ["図だけ", FLOW], ["箇条書き＋図", `${BULLETS}\n\n${FLOW}`]])("%s: 題名と内容の間に出て、重ならない", async (_n, body) => {
    const p = await page(file, `# 上期の結果\n\n> ${LINE}\n\n${body}`);
    const line = boxOf(p.shapes.find((s) => s.includes(LINE))!);
    const title = p.raw.placeholders.find((x) => x.type.toLowerCase().includes("title"))!.style;
    expect(line.y).toBeGreaterThanOrEqual(title.y + title.h - 0.05);

    const plan = slideBindingPlan(p.slide, p.layout);
    const used = [
      ...plan.assignments.filter((a) => a.content.role === "body").map((a) => p.layout.placeholders.find((x) => x.idx === a.placeholder.idx)!),
      ...figureRegions(p.slide, p.layout.placeholders).flatMap((r) => (r.ph ? [r.ph] : [])),
    ];
    expect(used.length).toBeGreaterThan(0);
    for (const u of used) {
      const before = p.raw.placeholders.find((x) => x.idx === u.idx);
      expect(u.style.y).toBeGreaterThanOrEqual(line.y + line.h);
      if (before) expect(u.style.y + u.style.h).toBeLessThanOrEqual(before.style.y + before.style.h + 0.01);
    }
    for (const s of p.shapes.filter((x) => /<a:t>[^<]*(受付|審査|承認|通知|計画を上回った)/.test(x))) expect(boxOf(s).y).toBeGreaterThanOrEqual(line.y + line.h - 0.01);
    expect(p.html).toContain(LINE);
    expect(p.issues.filter((d) => d.id === "unbound-content")).toEqual([]);
    expect(p.issues.filter((d) => d.id === "field-row-rescued").map((d) => d.message)).toEqual([expect.stringMatching(/^副題: 専用枠が/)]);
    expect(serializeMd(p.deck)).toContain(`> ${LINE}`);
  });

  it("プレビューも同じ場所に描く", async () => {
    const p = await page(file, `# 上期の結果\n\n> ${LINE}\n\n${BULLETS}`);
    const style = /data-field-note="true" style="([^"]*)"/.exec(p.html)![1];
    expect(parseFloat(/top:([\d.]+)%/.exec(style)![1])).toBeCloseTo((boxOf(p.shapes.find((s) => s.includes(LINE))!).y / 7.5) * 100, 1);
  });

  it("副題の無いページの枠は動かない", async () => {
    const p = await page(file, `# 上期の結果\n\n${BULLETS}`);
    const boxes = (l: typeof p.raw) => l!.placeholders.map(({ idx, style: { x, y, w, h, fontSize } }) => ({ idx, x, y, w, h, fontSize }));
    expect(boxes(p.layout)).toEqual(boxes(p.raw));
  });

  it("結論の行もあれば、副題・結論・表の順に並ぶ", async () => {
    const p = await page(file, `# 上期の結果\n\n> ${LINE}\n\n${TABLE}\n\nTakeaway: 計画どおり`);
    const y = (t: string) => boxOf(p.shapes.find((s) => s.includes(t))!);
    expect(y("計画どおり").y).toBeGreaterThanOrEqual(y(LINE).y + y(LINE).h);
    const table = boxOf(p.xml.slice(p.xml.indexOf("<p:graphicFrame>")));
    expect(table.y).toBeGreaterThanOrEqual(y("計画どおり").y + y("計画どおり").h);
  });
});

describe("#1110 題名と副題だけのページ", () => {
  it.each([STANDARD, VELIS, EXECUTIVE])("`<!-- section -->` を書かない章扉でも、空いた枠に入る（%s）", async (file) => {
    const p = await page(file, `# 第 2 章\n\n> ${LINE}`);
    expect(p.xml).toContain(LINE);
    expect(p.html).toContain(LINE);
    expect(p.issues.filter((d) => d.id === "unbound-content")).toEqual([]);
  });

  it.each(["", "<!-- section -->\n"])("入れられる枠が無い章扉では、題名の下に出る（%j）", async (marker) => {
    const p = await page(HANDMADE, `${marker}# 第 2 章\n\n> ${LINE}`);
    const line = boxOf(p.shapes.find((s) => s.includes(LINE))!);
    const title = p.raw.placeholders.find((x) => x.type === "title")!.style;
    expect(line.x).toBeCloseTo(title.x + 0.1, 1); // 題名の文字の左端
    expect(line.y).toBeGreaterThanOrEqual(title.y + title.h);
    expect(p.html).toContain(LINE);
    expect(p.issues.filter((d) => d.id === "unbound-content")).toEqual([]);
  });

  it("表紙の副題の枠に型が無いテンプレートでも、その枠に入る（#128）", async () => {
    const p = await page(LEGACY, `# 事業計画\n\n## ${LINE}`, true);
    const box = p.raw.placeholders.find((x) => x.idx === "4294967294")!.style;
    const line = boxOf(p.shapes.find((s) => s.includes(LINE))!);
    expect(line.y).toBeCloseTo(box.y, 1);
    expect(p.html).toContain(LINE);
    expect(p.issues.filter((d) => d.id === "unbound-content")).toEqual([]);
  });

  it("その表紙では、分類（Category:）も副題の下に 1 行で出る（#128）", async () => {
    const p = await page(LEGACY, `# 事業計画\n\n> ${LINE}\n\nCategory: 経営会議`, true);
    const box = p.shapes.find((s) => s.includes(LINE))!;
    expect(box.indexOf("経営会議")).toBeGreaterThan(box.indexOf(LINE));
    expect(p.html).toContain("経営会議");
    expect(p.issues.filter((d) => d.id === "unbound-content")).toEqual([]);
  });
});

describe("#1110 カード・手順・数字カードのページ", () => {
  const cells = (marker: string, n: number) => `# 題名\n\n> ${LINE}\n\n<!-- ${marker} -->\n` + Array.from({ length: n }, (_, i) => `### 項目${i + 1}\n\n- 内容${i + 1}`).join(`\n\n<!-- ${marker} -->\n\n`);

  it.each([["card", 3], ["step", 4], ["kpi", 3], ["compare", 2]])("%s: 題名とカードの間の空きに出て、枠は動かない", async (marker, n) => {
    const p = await page(HANDMADE, cells(marker, n));
    expect(p.raw.name).toMatch(/^(09|1[0-2])_/);
    const line = boxOf(p.shapes.find((s) => s.includes(LINE))!);
    const title = p.raw.placeholders.find((x) => x.type === "title")!.style;
    expect(line.y).toBeGreaterThanOrEqual(title.y + title.h);
    const cards = p.raw.decorations.filter((d) => d.h > 2);
    expect(cards.length).toBeGreaterThan(1);
    for (const c of cards) expect(line.y + line.h).toBeLessThanOrEqual(c.y);
    expect(p.layout.placeholders).toBe(p.raw.placeholders);
    expect(p.issues.filter((d) => d.id === "unbound-content")).toEqual([]);
  });

  it("空きが無ければ描かずに、消えることを知らせる", async () => {
    const p = await page("配布資料_公文書高密度_旧手作り_TemplateOnly.pptx", cells("compare", 2));
    expect(p.xml).not.toContain(LINE);
    expect(p.issues.some((d) => d.id === "unbound-content")).toBe(true);
  });
});
