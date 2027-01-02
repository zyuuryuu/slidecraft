/**
 * #1335: `Kicker:` on a page whose layout has no box for it (a source, two columns, a table) is drawn above the title.
 * #1333: on the layout that has the box, a table or a second text does not go into it.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTemplate, autoSelectLayout, type TemplateData, type LayoutInfo } from "../src/engine/template-loader";
import { buildCatalog, placeholderRole } from "../src/engine/template-catalog";
import { parseMd } from "../src/engine/md-parser";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { bindContentByRole } from "../src/engine/placeholder-binding";
import { planFieldRescue } from "../src/engine/field-rescue";
import { planTopStrip } from "../src/engine/top-strip";
import { figureRegions } from "../src/engine/visual-placement";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { generatePptx } from "../src/engine/placeholder-filler";
import { SlideCard } from "../src/components/SlidePreview";
import type { DeckIR } from "../src/engine/slide-schema";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx"));
const templates = new Map<string, TemplateData>();
beforeAll(async () => { for (const f of FILES) templates.set(f, await loadTemplate(readFileSync(resolve(DIR, f)))); });

const TABLE = "| 曜日 | 開館 |\n|---|---|\n| 月曜 | 休館 |";
const deckOf = (page: string): DeckIR => parseMd(`# 表紙\n\n---\n${page}\n\n---\n# 終わり\n\n- 以上`);
const PAGES = {
  source: "# 章の名前と出典\nKicker: 運営\n\n- 朝と夕方に分けて送る\n\nSource: 業務手引き",
  columns: "# 二つの領域\nKicker: 運営\n\n<!-- col -->\n## 平日\n- 朝が多い\n<!-- col -->\n## 休日\n- 昼が多い",
  table: `# 文と表\nKicker: 運営\n\n- 夕方に来る人が増えた\n\n${TABLE}`,
  longTitle: "# 章の名前を書いたまま、題がとても長くなって二行に折り返してしまうページの例をここに置いて確かめる\nKicker: 運営\n\n- 朝と夕方に分けて送る\n\nSource: 業務手引き",
};
const draw = (tpl: TemplateData, deck: DeckIR) => {
  const slide = deck.slides[1];
  const name = slide.layout !== "auto" ? slide.layout : autoSelectLayout(slide, 1, deck.slides.length, buildCatalog(tpl));
  const layout = findSlideLayout(tpl, slide, name)!;
  const bound = bindContentByRole(slide, layout.placeholders);
  return { slide, layout, bound, rescue: planFieldRescue(slide, layout, bound) };
};
type R = { x: number; y: number; w: number; h: number };
const meets = (a: R, b: R) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;
const titleOf = (l: LayoutInfo) => l.placeholders.find((p) => placeholderRole(p) === "title")!;

describe.each(FILES)("#1335 %s", (file) => {
  it.each(Object.entries(PAGES))("%s: the chapter's name stands above the title, on the page, in the PPTX and the preview", async (_, page) => {
    const tpl = templates.get(file)!, deck = deckOf(page);
    const { slide, layout, rescue } = draw(tpl, deck);
    const line = rescue.kicker!;
    expect(line.text).toBe("運営");
    expect(line.rect.y).toBeGreaterThan(0.05);
    expect(line.rect.y + line.rect.h).toBeLessThan(titleOf(layout).style.y + titleOf(layout).style.h - 0.3);
    expect(line.rect.x).toBeCloseTo(titleOf(layout).style.x + (titleOf(layout).style.insets?.l ?? 0.1), 2);
    const rule = layout.decorations.filter((d) => d.h < 0.2);
    expect(rule.filter((d) => meets(d, line.rect))).toEqual([]);
    const issues = diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).filter((i) => i.slideIndex === 1);
    expect(issues.filter((i) => i.id === "unbound-content")).toEqual([]);
    expect(issues.find((i) => i.id === "field-row-rescued" && i.message.includes("Kicker:"))?.level).toBe("info");

    const xml = await (await JSZip.loadAsync(await generatePptx(deck, tpl))).file("ppt/slides/slide2.xml")!.async("string");
    const sp = xml.split("<p:sp>").filter((x) => x.includes("<a:t>運営</a:t>"));
    expect(sp).toHaveLength(1);
    expect(sp[0]).toContain(`<a:off x="${Math.round(line.rect.x * 914400)}" y="${Math.round(line.rect.y * 914400)}"/>`);
    if (page.includes("Source:")) expect(xml).toContain("業務手引き");
    const html = renderToStaticMarkup(<SlideCard slide={slide} slideIndex={1} totalSlides={3} layout={layout} masterBgColor={tpl.masterBgColor} masterDecorations={tpl.masterDecorations} masterStaticTexts={tpl.masterStaticTexts} scale={96} exportMode />);
    expect(html.match(/>運営</g)).toHaveLength(1);
  });

  it("looks as in the template's own Kicker box, when the title is short", () => {
    const tpl = templates.get(file)!;
    const own = tpl.layouts.find((l) => l.name === "Content.1Body.Single+1Kicker")!.placeholders.find((p) => p.name === "Kicker.Top")!.style;
    const { kicker } = draw(tpl, deckOf(PAGES.source)).rescue;
    expect(kicker).toMatchObject({ fontPt: own.fontSize, color: own.fontColor, bold: own.bold });
  });

  it("the list of chapters at the top right keeps clear of it", () => {
    const tpl = templates.get(file)!;
    const { slide, layout, bound, rescue } = draw(tpl, deckOf(PAGES.source.replace("Kicker: 運営", "Kicker: 運営\nSticker: 試案")));
    const strip = planTopStrip(slide, layout, bound, tpl).strip!;
    expect(meets(strip.box, rescue.kicker!.rect)).toBe(false);
  });

  it("a page without the row has no such line", () => {
    expect(draw(templates.get(file)!, deckOf(PAGES.source.replace("Kicker: 運営\n", ""))).rescue.kicker).toBeUndefined();
  });

  it.each(["Kicker", "Callout"])("#1333: text and a table on the %s layout: the table is under the text, not in the line's box", (kind) => {
    const tpl = templates.get(file)!;
    const { slide, layout } = draw(tpl, deckOf(`<!-- slide: Content.1Body.Single+1${kind} -->\n${PAGES.table.replace("Kicker:", kind === "Kicker" ? "Kicker:" : "Takeaway:")}`));
    const box = figureRegions(slide, layout.placeholders)[0].ph!.style;
    expect(box.h).toBeGreaterThan(1);
    const bodyTop = tpl.layouts.find((l) => l.name === layout.name)!.placeholders.find((p) => p.name === "Body.Center")!.style.y;
    expect(box.y).toBeGreaterThanOrEqual(bodyTop - 0.01);
  });

  it("#1333: two columns on the Kicker layout both get a box in the body, with and without the row", () => {
    const tpl = templates.get(file)!;
    for (const row of ["Kicker: 運営\n", ""]) {
      const { bound, layout } = draw(tpl, deckOf(`<!-- slide: Content.1Body.Single+1Kicker -->\n# 二つの領域\n${row}\n<!-- col -->\n- 朝が多い\n<!-- col -->\n- 昼が多い`));
      const boxes = [...bound].filter(([, c]) => /^[12]$/.test(c.idx)).map(([idx]) => layout.placeholders.find((p) => p.idx === idx)!);
      expect(boxes).toHaveLength(2);
      expect(boxes.map((p) => p.name)).not.toContain("Kicker.Top");
    }
  });
});

describe("a column on a layout with a conclusion box and no conclusion", () => {
  it("still goes into that box, as before", () => {
    const { bound, layout } = draw(templates.get(FILES[0])!, deckOf("<!-- slide: Content.1Body.Single+1Callout -->\n# 二つの領域\n\n<!-- col -->\n- 朝が多い\n<!-- col -->\n- 昼が多い"));
    expect([...bound].filter(([, c]) => /^[12]$/.test(c.idx)).map(([idx]) => layout.placeholders.find((p) => p.idx === idx)!.name).sort()).toEqual(["Body.Center", "Callout.Top"]);
  });
});

describe("no room above the title", () => {
  it("the row stays reported as lost", () => {
    const tpl = templates.get(FILES[0])!;
    const high = { ...tpl, layouts: tpl.layouts.map((l) => ({ ...l, placeholders: l.placeholders.map((p) => (placeholderRole(p) === "title" ? { ...p, anchor: undefined, style: { ...p.style, y: 0.1 } } : p)) })) };
    const deck = deckOf(PAGES.source);
    expect(draw(high, deck).rescue.kicker).toBeUndefined();
    expect(diagnoseDeck(deck, buildCatalog(high), high.layouts).filter((i) => i.id === "unbound-content")[0].message).toContain("Kicker:");
  });
});
