/**
 * two-column-tables-1323.test.tsx — slides in two columns with a table, a long source or a ```layout block:
 * #1323 the other column vanished when a `Source:` row was written, #1324 the table stayed at its smallest text,
 * #1326 a long source was cut at the right in the preview, #1327 a ```layout block was printed as its HTML.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { loadTemplate, autoSelectLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { bodyPlaceholders, figureRegions } from "../src/engine/visual-placement";
import { drawnSlide } from "../src/engine/group-draw";
import { bindContentByRole } from "../src/engine/placeholder-binding";
import { planFieldRescue } from "../src/engine/field-rescue";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { generatePptx } from "../src/engine/placeholder-filler";
import { tableFit, TABLE_CELL } from "../src/engine/table-layout";
import { tableOverflow } from "../src/engine/table-fit";
import { slideFigures } from "../src/engine/slide-figures";
import { SlideCard } from "../src/components/SlidePreview";

const DIR = resolve(__dirname, "../public/templates/slide");
const BUNDLED = readdirSync(DIR).filter((f) => f.endsWith("_TemplateOnly.pptx")).map((f) => resolve(DIR, f));
/** Made elsewhere: two typeless body boxes a layout, no box for a source. */
const COMPANY = ["Twin_Bunka93897601_TemplateOnly.pptx", "Dirty_AllBody_TemplateOnly.pptx"].map((f) => resolve(__dirname, "fixtures/templates", f));
const ALL = [...BUNDLED, ...COMPANY].map((f) => [f.split("/").pop()!, f] as const);
const load = (file: string) => loadTemplate(readFileSync(file));

const TABLE = "| 品目 | 棚 |\n| --- | --- |\n| ねじ | 東 |\n| くぎ | 西 |";
const deckOf = (body: string) => parseMd(`# 表紙\n\n- あ\n\n---\n\n# 倉庫の棚\n\n${body}\n\n---\n\n# 次\n\n- い\n`);
const cols = (left: string, right: string, rest = "") => `<!-- col -->\n${left}\n\n<!-- col -->\n${right}\n\n${rest}`;

function drawn(tpl: TemplateData, deck: ReturnType<typeof deckOf>) {
  const stored = deck.slides[1];
  const layout = findSlideLayout(tpl, stored, autoSelectLayout(stored, 1, 3, buildCatalog(tpl)))!;
  const slide = drawnSlide(stored, layout);
  const note = planFieldRescue(slide, layout, bindContentByRole(slide, layout.placeholders)).note;
  const html = renderToStaticMarkup(
    <SlideCard slide={stored} slideIndex={1} totalSlides={3} layout={layout} masterBgColor={tpl.masterBgColor} masterDecorations={tpl.masterDecorations}
      masterStaticTexts={tpl.masterStaticTexts} masterBackgroundGradient={tpl.masterBackgroundGradient} themeColors={tpl.themeColors} themeFonts={tpl.themeFonts} scale={96} exportMode />,
  );
  return { layout, slide, note, html, issues: diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).filter((d) => d.slideIndex === 1).map((d) => d.id) };
}
const slideXml = async (tpl: TemplateData, deck: ReturnType<typeof deckOf>) => (await JSZip.loadAsync(await generatePptx(deck, tpl))).file("ppt/slides/slide2.xml")!.async("string");

describe.each(ALL)("%s", (_, file) => {
  it.each([["right", cols("### 左の見出し\n- 左の文", `### 右の見出し\n${TABLE}`, "Source: 架空の台帳")], ["left", cols(`### 左の見出し\n${TABLE}`, "### 右の見出し\n- 左の文", "Source: 架空の台帳")]])(
    "#1323 a table in the %s column and a source: both columns are drawn", async (_side, body) => {
      const tpl = await load(file);
      const deck = deckOf(body);
      const { html, issues } = drawn(tpl, deck);
      const xml = await slideXml(tpl, deck);
      for (const word of ["左の見出し", "左の文", "右の見出し", "ねじ", "くぎ", "架空の台帳"]) {
        expect(html, word).toContain(word);
        expect(xml, word).toContain(word);
      }
      expect(issues).not.toContain("unbound-content");
      expect(issues).not.toContain("figure-dropped");
    });

  it("#1324 a table under a heading takes larger text while its column has room", async () => {
    const tpl = await load(file);
    const { layout, slide } = drawn(tpl, deckOf(cols("### 左\n- 左の文", `### 右\n${TABLE}`)));
    const r = figureRegions(slide, layout.placeholders)[0];
    const box = r.ph!.style;
    if (r.figure.kind !== "table") throw new Error("no table");
    expect(tableFit(r.figure.rows, box).fontPt).toBeGreaterThan(Math.min(TABLE_CELL.fontPt, box.fontSize - 1));
  });

  it("#1326 a long source takes the lines it needs, inside the slide and below the text", async () => {
    const tpl = await load(file);
    const long = Array.from({ length: 6 }, (_, i) => `架空の資料その${i + 1}「たいへん長い題名の報告書」`).join("、");
    const { layout, slide, note, html } = drawn(tpl, deckOf(cols("### 左\n- 左の文", "### 右\n- 右の文", `Source: ${long}`)));
    if (!note) return; // a template with a box of its own for the source
    expect(note.wrap).toBe(true);
    expect(note.rect.y + note.rect.h).toBeLessThanOrEqual(7.5);
    const one = drawn(tpl, deckOf(cols("### 左\n- 左の文", "### 右\n- 右の文", "Source: 短い"))).note!;
    expect(one.wrap).toBeUndefined();
    expect(note.rect.h).toBeGreaterThan(one.rect.h);
    // It grows upwards, off the footer; under the cards of a template, where the text keeps its box, downwards and beside the page number.
    for (const p of layout.placeholders.filter((p) => p.style.y >= one.rect.y && p.style.x < note.rect.x + note.rect.w)) expect(note.rect.y + note.rect.h).toBeLessThanOrEqual(p.style.y);
    for (const p of bodyPlaceholders(layout.placeholders)) if (slide.placeholders.some((c) => c.idx === p.idx)) expect(p.style.y + p.style.h).toBeLessThanOrEqual(note.rect.y + 0.01);
    expect(html).toContain("その6");
  });

  it("#1327 a ```layout block in a column is drawn there, under its heading", async () => {
    const tpl = await load(file);
    const deck = deckOf(cols("### 左\n```layout\n<div><h3>枠の題</h3><p>枠の文</p></div>\n```", "### 右\n- 右の文"));
    const { layout, slide, html } = drawn(tpl, deck);
    const r = figureRegions(slide, layout.placeholders)[0];
    const [left, right] = bodyPlaceholders(layout.placeholders).map((p) => p.style).sort((a, b) => a.x - b.x || a.y - b.y).filter((b, i, all) => i === 0 || b.x > all[i - 1].x);
    expect(r.ph!.style.x).toBeCloseTo(left.x, 1);
    expect(r.ph!.style.x + r.ph!.style.w).toBeLessThanOrEqual(right.x);
    const xml = await slideXml(tpl, deck);
    for (const out of [html, xml]) {
      for (const word of ["左", "枠の題", "枠の文", "右の文"]) expect(out, word).toContain(word);
      for (const raw of ["```", "&lt;div", "&lt;h3"]) expect(out, raw).not.toContain(raw);
    }
  });
});

describe("reading and writing", () => {
  const BLOCK = "```layout\n<p>枠の文</p>\n```";
  it("#1327 a ```layout block keeps its column through the Markdown; any other fence stays text", () => {
    for (const body of [cols(`### 左\n${BLOCK}`, "- 右"), cols("- 左", BLOCK), cols(BLOCK, BLOCK), `<!-- card -->\n### 一\n${BLOCK}\n\n<!-- card -->\n### 二\n- 文`]) {
      const deck = deckOf(body);
      const again = parseMd(serializeMd(deck));
      expect(slideFigures(again.slides[1])).toEqual(slideFigures(deck.slides[1]));
      expect(again.slides[1].placeholders).toEqual(deck.slides[1].placeholders);
    }
    expect(slideFigures(deckOf(cols("```yaml\na: 1\n```", "- 右")).slides[1])).toEqual([]);
  });

  it("the blank lines around a table are not text: they do not push it down", () => {
    const text = (body: string) => deckOf(cols("- 左", body)).slides[1].placeholders.find((p) => p.idx === "2")!.paragraphs.map((p) => p.segments.map((s) => s.text).join(""));
    expect(text(`### 右\n\n${TABLE}\n\n元の話: 棚の並べ方`)).toEqual(["右", "元の話: 棚の並べ方"]);
    expect(text("### 右\n\n- 一\n\n- 二")).toEqual(["右", "", "一", "", "二"]); // those between texts stay
  });

  it("a sentence written with a full table no longer pushes the table onto the source", async () => {
    const tpl = await load(BUNDLED.find((f) => f.includes("技術報告"))!);
    const rows = ["準備", "数える", "照合", "報告", "保管", "点検"].map((s) => `| ${s} | 棚の番号を読み取り、箱の数を声に出して数える | 読み取り機 |`).join("\n");
    const { layout, slide, issues } = drawn(tpl, deckOf(cols("- 左", `### 作業\n| 段階 | 作業 | 道具 |\n| --- | --- | --- |\n${rows}\n\n元の話: 棚の並べ方`, "Source: 架空の台帳")));
    const r = figureRegions(slide, layout.placeholders)[0];
    expect(r.figure.kind === "table" && tableOverflow(r.figure.rows, r.ph!.style)).toBeUndefined();
    expect(issues).not.toContain("table-overflow");
  });
});
