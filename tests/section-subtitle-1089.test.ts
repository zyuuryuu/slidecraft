/**
 * section-subtitle-1089.test.ts — #1089: a chapter page's subtitle vanished on PowerPoint's standard "Section
 * Header" (title + a body-typed text box, no subtitle role), the way the authoring guide tells an AI to write it.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { loadTemplate, autoSelectLayout } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { materializeDerivedSlides } from "../src/engine/deck-sections";
import { bindContentByRole, buildFieldMap, unboundContent } from "../src/engine/placeholder-binding";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { generatePptx } from "../src/engine/placeholder-filler";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";

const FIX = resolve(__dirname, "fixtures/templates");
// 文化庁の配布テンプレの構成を写したもの（Office 標準の「セクション見出し」）と、velis（題名＋説明文の枠）。
const STANDARD = "Twin_Bunka93897601_TemplateOnly.pptx";
const VELIS = "lrk-slides-velis_CC0.pptx";
const deckOf = (section: string) => `# 表紙\n\n---\n\n<!-- section -->\n# 上期の結果\n\n${section}\n\n---\n\n# 本文\n\n- a`;

async function chapter(file: string, section: string, pin?: string) {
  const tpl = await loadTemplate(readFileSync(resolve(FIX, file)));
  const catalog = buildCatalog(tpl);
  const deck = parseMd(deckOf(section).replace("<!-- section -->", pin ? `<!-- slide: ${pin} -->\n<!-- section -->` : "$&"));
  const slide = materializeDerivedSlides(deck, catalog).slides[1];
  const layout = tpl.layouts.find((l) => l.name === autoSelectLayout(slide, 1, 3, catalog))!;
  return { tpl, catalog, deck, slide, layout, bound: bindContentByRole(slide, layout.placeholders) };
}

// velis はマスターが 2 つあり（#99）、章扉は自動では 2 つ目のマスターの枠 1 に、1 つ目を指定すれば枠 14 に入る。
describe.each([[STANDARD, "1", undefined], [VELIS, "1", undefined], [VELIS, "14", "Section Title"]])("#1089 %s 枠 %s", (file, box, pin) => {
  it.each(["> 売上は計画を上回った", "## 売上は計画を上回った"])("puts %j in the text box under the title, in the file too", async (md) => {
    const { tpl, catalog, deck, slide, layout, bound } = await chapter(file, md, pin);
    expect(catalog.find((e) => e.name === layout.name)?.role).toBe("section");
    expect(bound.get(box)?.idx).toBe("16");
    expect(unboundContent(slide, layout.placeholders)).toEqual([]);
    expect(diagnoseDeck(deck, catalog, tpl.layouts).filter((i) => i.slideIndex === 1 && i.id === "unbound-content")).toEqual([]);
    const zip = await JSZip.loadAsync(await generatePptx(deck, tpl));
    expect(await zip.file("ppt/slides/slide2.xml")!.async("string")).toContain("売上は計画を上回った");
  });

  it("the form edits it in the box it is drawn in, and it stays a subtitle in the Markdown", async () => {
    const { deck, slide, layout } = await chapter(file, "> 副題", pin);
    const fields = buildFieldMap(slide, layout.placeholders);
    expect(fields).toContainEqual({ phIdx: box, contentIdx: "16" });
    // no other field is lost to it
    const bare = { ...slide, placeholders: slide.placeholders.filter((p) => p.idx !== "16") };
    expect(fields.map((f) => f.phIdx)).toEqual(buildFieldMap(bare, layout.placeholders).map((f) => f.phIdx));
    expect(serializeMd(deck)).toContain("> 副題");
  });
});

describe("#1089 what keeps its place", () => {
  it("body text wins the box; the subtitle is then still reported", async () => {
    const { layout, slide } = await chapter(STANDARD, "> 副題");
    const withBody = { ...slide, placeholders: [...slide.placeholders, { idx: "1", paragraphs: [{ segments: [{ text: "本文" }] }] }] };
    expect(bindContentByRole(withBody, layout.placeholders).get("1")?.idx).toBe("1");
    expect(unboundContent(withBody, layout.placeholders).map((u) => u.content.idx)).toEqual(["16"]);
  });

  it("a figure keeps the box", async () => {
    const { layout, slide } = await chapter(STANDARD, "> 副題\n\n| a | b |\n|---|---|\n| 1 | 2 |");
    const box = (await chapter(STANDARD, "> 副題")).layout;
    expect([...bindContentByRole(slide, layout.placeholders).values()].map((c) => c.idx)).not.toContain("16");
    expect(bindContentByRole(slide, box.placeholders).has("1")).toBe(false);
  });

  it("a box for the chapter number (two characters wide) does not take it", async () => {
    const { bound, slide, layout } = await chapter("技術報告_スタンダード水色_旧手作り_TemplateOnly.pptx", "> 副題");
    expect(layout.name).toBe("01_章扉");
    expect(bound.has("1")).toBe(false);
    expect(unboundContent(slide, layout.placeholders)).toHaveLength(1);
  });

  it("a slide that is not a chapter page binds as before", async () => {
    const { layout, slide } = await chapter(STANDARD, "> 副題");
    const plain = { ...slide, sectionBreak: undefined };
    expect(bindContentByRole(plain, layout.placeholders).has("1")).toBe(false);
  });
});
