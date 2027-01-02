/**
 * text-below-1325.test.tsx — #1325: a text written below a table or a figure is drawn below it, in the preview and in the
 * PPTX alike; the order survives the Markdown, and an edit of the text in the form keeps the figure in its place.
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
import { figureRegions } from "../src/engine/visual-placement";
import { drawnSlide } from "../src/engine/group-draw";
import { bindContentByRole } from "../src/engine/placeholder-binding";
import { applyFieldRescue, planFieldRescue } from "../src/engine/field-rescue";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { generatePptx } from "../src/engine/placeholder-filler";
import { slideFigures } from "../src/engine/slide-figures";
import { applyFieldEditOps } from "../src/engine/field-edit-ops";
import { tableOverflow } from "../src/engine/table-fit";
import { tableFit, TABLE_CELL } from "../src/engine/table-layout";
import { SlideCard } from "../src/components/SlidePreview";

const DIR = resolve(__dirname, "../public/templates/slide");
const ALL = readdirSync(DIR).filter((f) => f.endsWith("_TemplateOnly.pptx")).map((f) => [f, resolve(DIR, f)] as const);
const TABLE = "| 品目 | 棚 |\n| --- | --- |\n| ねじ | 東 |\n| くぎ | 西 |";
const FLOW = "```diagram\ntype: flowchart\ndirection: LR\nnodes:\n  - {id: a, label: 読む}\n  - {id: b, label: 数える}\nedges:\n  - {from: a, to: b}\n```";
const BLOCK = "```layout\n<div><h3>枠の題</h3><p>枠の文</p></div>\n```";
const deckOf = (body: string) => parseMd(`# 表紙\n\n- あ\n\n---\n\n# 倉庫の棚\n\n${body}\n\n---\n\n# 次\n\n- い\n`);
const right = (body: string) => `<!-- col -->\n### 左\n- 左の文\n\n<!-- col -->\n${body}`;

/** Where each text and the one figure of page 2 are drawn. */
function drawn(tpl: TemplateData, deck: ReturnType<typeof deckOf>) {
  const stored = deck.slides[1];
  const layout = findSlideLayout(tpl, stored, autoSelectLayout(stored, 1, 3, buildCatalog(tpl)))!;
  const slide = drawnSlide(stored, layout);
  const bound = bindContentByRole(slide, layout.placeholders);
  const plan = planFieldRescue(slide, layout, bound);
  const texts = applyFieldRescue(bound, plan);
  const boxOf = (word: string) => layout.placeholders.find((p) => texts.get(p.idx)?.paragraphs.some((q) => q.segments.some((s) => s.text.includes(word))))!;
  const figure = figureRegions(slide, layout.placeholders)[0];
  return { layout, slide, plan, boxOf, figure, box: figure.ph!.style, issues: diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).filter((d) => d.slideIndex === 1).map((d) => d.id) };
}
const html = (tpl: TemplateData, deck: ReturnType<typeof deckOf>, layout: ReturnType<typeof drawn>["layout"]) => renderToStaticMarkup(
  <SlideCard slide={deck.slides[1]} slideIndex={1} totalSlides={3} layout={layout} masterBgColor={tpl.masterBgColor} masterDecorations={tpl.masterDecorations}
    masterStaticTexts={tpl.masterStaticTexts} masterBackgroundGradient={tpl.masterBackgroundGradient} themeColors={tpl.themeColors} themeFonts={tpl.themeFonts} scale={96} exportMode />,
);
const count = (text: string, word: string) => text.split(word).length - 1;

describe.each(ALL)("%s", (_, file) => {
  it.each([
    ["a column with a heading", right(`### 右\n${TABLE}\n\n- 下の文`), "右"],
    ["a column with a diagram", right(`### 右\n${FLOW}\n\n- 下の文`), "右"],
    ["a column with a layout block", right(`### 右\n${BLOCK}\n\n- 下の文`), "右"],
    ["the one body", `- 上の文\n\n${TABLE}\n\n- 下の文`, "上の文"],
    ["arrange: stack", `<!-- arrange: stack -->\n- 上の文\n\n${FLOW}\n\n- 下の文`, "上の文"],
  ])("%s: above, figure, below", async (_where, body, above) => {
    const tpl = await loadTemplate(readFileSync(file));
    const deck = deckOf(`${body}\n\nSource: 架空の台帳`);
    const { layout, plan, boxOf, box, issues } = drawn(tpl, deck);
    const [top, bottom] = [boxOf(above).style, boxOf("下の文").style];
    expect(top.y + top.h).toBeLessThanOrEqual(box.y + 0.01);
    expect(box.y + box.h).toBeLessThanOrEqual(bottom.y + 0.01);
    expect(bottom.x).toBeCloseTo(box.x, 1);
    if (plan.note) expect(bottom.y + bottom.h).toBeLessThanOrEqual(plan.note.rect.y + 0.01);
    expect(issues.filter((id) => /overflow|dropped|unbound|cramped/.test(id))).toEqual([]);
    const xml = await (await JSZip.loadAsync(await generatePptx(deck, tpl))).file("ppt/slides/slide2.xml")!.async("string");
    for (const out of [html(tpl, deck, layout), xml]) for (const word of [above, "下の文"]) expect(count(out, `>${word}<`), word).toBe(1);
  });

  it("a table written first stands at the top and keeps its larger text", async () => {
    const tpl = await loadTemplate(readFileSync(file));
    const { boxOf, box, figure, layout } = drawn(tpl, deckOf(`${TABLE}\n\n- 下の文`));
    expect(box.y + box.h).toBeLessThanOrEqual(boxOf("下の文").style.y + 0.01);
    expect(layout.placeholders.some((p) => p.belowOf)).toBe(false); // no text above: the body itself moves down
    if (figure.figure.kind !== "table") throw new Error("no table");
    expect(tableFit(figure.figure.rows, box).fontPt).toBeGreaterThan(TABLE_CELL.fontPt);
    expect(tableOverflow(figure.figure.rows, box)).toBeUndefined();
  });
});

describe("what stays as it was", () => {
  const load = () => loadTemplate(readFileSync(ALL.find(([f]) => f.includes("技術報告"))![1]));

  it("a figure with all its text above it says nothing about the order", () => {
    for (const body of [`- 上の文\n\n${TABLE}`, right(`- 上の文\n\n${FLOW}`), TABLE]) expect(slideFigures(deckOf(body).slides[1])[0]).not.toHaveProperty("textAbove");
  });

  it("a diagram beside the text stays beside it", async () => {
    const { boxOf, box, layout } = drawn(await load(), deckOf(`- 上の文\n\n${FLOW}\n\n- 下の文`));
    expect(boxOf("上の文")).toBe(boxOf("下の文"));
    expect(box.x).toBeGreaterThan(boxOf("上の文").style.x + 1);
    expect(layout.placeholders.some((p) => p.belowOf)).toBe(false);
  });

  it("a numbered list that goes on after the table is not divided: it would count from 1 again", async () => {
    const { boxOf } = drawn(await load(), deckOf(right(`1. 読む\n\n${TABLE}\n\n2. 数える`)));
    expect(boxOf("読む")).toBe(boxOf("数える"));
  });

  it("a note (※) after the table still goes to the source: it is no text below", async () => {
    const { slide, layout } = drawn(await load(), deckOf(`- 上の文\n\n${TABLE}\n\n※ 数は架空です`));
    expect(JSON.stringify(slide.placeholders.find((p) => p.idx === "source"))).toContain("※ 数は架空です");
    expect(layout.placeholders.some((p) => p.belowOf)).toBe(false);
  });

  it("text and table too long to stand one above the other are placed side by side, nothing lost", async () => {
    const lines = Array.from({ length: 6 }, (_, i) => `- 棚の番号を読み取り、箱の数を数える（${i + 1}）`).join("\n");
    const rows = Array.from({ length: 7 }, (_, i) => `| 品目${i + 1} | 東 |`).join("\n");
    const { boxOf, box, issues } = drawn(await load(), deckOf(`${lines}\n\n| 品目 | 棚 |\n| --- | --- |\n${rows}\n\n- 下の文`));
    expect(box.x).toBeGreaterThan(boxOf("下の文").style.x + 1);
    expect(issues.filter((id) => /overflow|dropped|unbound/.test(id))).toEqual([]);
  });
});

describe("the order in the Markdown and in the form", () => {
  const order = (md: string, words: string[]) => words.map((w) => md.indexOf(w));
  it("survives reading and writing", () => {
    for (const body of [`- 上の文\n\n${TABLE}\n\n- 下の文`, `${TABLE}\n\n- 下の文`, right(`### 右\n${TABLE}\n\n- 下の文`), right(`${FLOW}\n\n- 下の文`), `- 上の文\n\n${FLOW}\n\n- 間の文\n\n${TABLE}\n\n- 下の文`]) {
      const deck = deckOf(body);
      const md = serializeMd(deck);
      expect(parseMd(md).slides[1]).toMatchObject({ placeholders: deck.slides[1].placeholders });
      expect(slideFigures(parseMd(md).slides[1])).toEqual(slideFigures(deck.slides[1]));
      expect(serializeMd(parseMd(md))).toBe(md);
      const at = order(md, ["上の文", "読む", "間の文", "ねじ", "下の文"].filter((w) => body.includes(w)));
      expect(at).toEqual([...at].sort((a, b) => a - b));
    }
  });

  const above = (text: string) => {
    const { slide } = applyFieldEditOps(deckOf(`- 一\n- 二\n\n${TABLE}\n\n- 三\n- 四`).slides[1], [{ op: "setField", idx: "1", text }]);
    return slide.table!.textAbove;
  };
  it("an edit of the text keeps the table between the same lines", () => {
    expect(above("- 一\n- 二\n- 三\n- 四")).toBe(2);
    expect(above("- 零\n- 一\n- 二\n- 三\n- 四")).toBe(3);
    expect(above("- 一\n- 二\n- 三\n- 四\n- 五")).toBe(2);
    expect(above("- 一\n- 二を直す\n- 三\n- 四")).toBe(2);
    expect(above("- 二\n- 三\n- 四")).toBe(1);
    expect(above("- 一\n- 二")).toBeUndefined(); // nothing is left below it
    expect(above("- 三\n- 四")).toBe(0);
  });
});
