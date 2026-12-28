/**
 * figures-in-columns-1140.test.tsx — #1140: on a slide split into columns, a figure / table / image is drawn in the column it
 * was written in, and the heading or text of that column stays. Both figures of a Before / After slide used to land in the
 * left column (the first in the heading band, at about 0.3pt), only the slide's first image became an image, and a heading
 * over a figure was dropped without a word.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import JSZip from "jszip";
import { renderToStaticMarkup } from "react-dom/server";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { loadTemplate, autoSelectLayout, type TemplateData, type LayoutInfo } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { figureRegions } from "../src/engine/visual-placement";
import { slideFigures } from "../src/engine/slide-figures";
import { slideBindingPlan } from "../src/engine/group-binding";
import { diagnoseDeck } from "../src/engine/deck-diagnostics";
import { beforeAfterOverlay } from "../src/engine/before-after";
import { generatePptx } from "../src/engine/placeholder-filler";
import { withColumnFigures } from "../src/engine/column-figures";
import type { SlideIR } from "../src/engine/slide-schema";
import { SlideCard } from "../src/components/SlidePreview";

const DIR = resolve(__dirname, "../public/templates/slide");
const BUNDLED = readdirSync(DIR).filter((f) => f.endsWith("_TemplateOnly.pptx"));
const load = (file: string) => loadTemplate(readFileSync(resolve(DIR, file)));
/** Templates made elsewhere: two typeless body boxes a layout, no compare layout. */
const COMPANY = ["Twin_Bunka93897601_TemplateOnly.pptx", "Dirty_AllBody_TemplateOnly.pptx"].map((f) => resolve(__dirname, "fixtures/templates", f));

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const figure = (n: number) => `\`\`\`diagram\ntype: flowchart\nnodes:\n  - { id: a, label: 図印${n} }\n  - { id: b, label: 次 }\nedges:\n  - { from: a, to: b }\n\`\`\``;
const table = (n: number) => `| 図印${n} | 値 |\n| --- | --- |\n| 甲 | 1 |`;
const image = (n: number) => `![図印${n}](${PNG})`;
const VISUALS = { figure, table, image };
const text = (n: number) => `### 見出し${n}\n\n- 本文${n}`;
const slideMd = (seps: string[], cells: string[]) => `# 二つの案\n\n${seps.map((s, i) => `<!-- ${s} -->\n${cells[i]}`).join("\n\n")}\n`;
/** The slide between two others, so that it is neither the cover nor the closing. */
const deckOf = (seps: string[], cells: string[]) => parseMd(`# 表紙\n\n- あ\n\n---\n\n${slideMd(seps, cells)}\n---\n\n# 次\n\n- い\n`);
const layoutOf = (tpl: TemplateData, slide: SlideIR): LayoutInfo => findSlideLayout(tpl, slide, autoSelectLayout(slide, 1, 3, buildCatalog(tpl)))!;

/** Where the visual marked 図印n and the text of column n are: the centre x and the height of their boxes. */
function whereIs(tpl: TemplateData, slide: SlideIR) {
  const layout = layoutOf(tpl, slide);
  const at = (p: LayoutInfo["placeholders"][number] | undefined) => p && { x: p.style.x + p.style.w / 2, y: p.style.y, w: p.style.w, h: p.style.h };
  const visual = (n: number) => at(figureRegions(slide, layout.placeholders).find((r) => JSON.stringify(r.figure).includes(`図印${n}`))?.ph);
  const words = (word: string) => {
    const a = slideBindingPlan(slide, layout).assignments.find((q) => JSON.stringify(q.content.content.paragraphs).includes(word));
    return at(a && layout.placeholders.find((p) => p.idx === a.placeholder.idx));
  };
  return { layout, visual, words };
}

const TWO_SIDES: Record<string, string[]> = { "before / after": ["before", "after"], compare: ["compare", "compare"], col: ["col", "col"] };
const kinds = Object.keys(VISUALS) as (keyof typeof VISUALS)[];

describe("#1140 a visual is drawn in the column it was written in", () => {
  describe.each(BUNDLED)("%s", (file) => {
    it.each(Object.keys(TWO_SIDES).flatMap((s) => kinds.map((k) => [s, k] as const)))("%s: a %s on both sides", async (sides, kind) => {
      const tpl = await load(file);
      const { visual } = whereIs(tpl, deckOf(TWO_SIDES[sides], [VISUALS[kind](1), VISUALS[kind](2)]).slides[1]);
      expect(visual(1)!.x).toBeLessThan(13.333 / 2);
      expect(visual(2)!.x).toBeGreaterThan(13.333 / 2);
      expect(Math.min(visual(1)!.h, visual(2)!.h)).toBeGreaterThan(2); // the body box, not the heading band
    });

    it.each(Object.keys(TWO_SIDES).flatMap((s) => kinds.map((k) => [s, k] as const)))("%s: a %s on one side, text on the other", async (sides, kind) => {
      const tpl = await load(file);
      for (const [cells, v, t] of [[[VISUALS[kind](1), text(2)], 1, 2], [[text(1), VISUALS[kind](2)], 2, 1]] as const) {
        const { visual, words } = whereIs(tpl, deckOf(TWO_SIDES[sides], [...cells]).slides[1]);
        for (const word of [`見出し${t}`, `本文${t}`]) {
          expect(Math.sign(visual(v)!.x - words(word)!.x), word).toBe(v - t);
        }
      }
    });

    it.each(kinds)("a heading and a sentence over a %s stay in its column and do not overlap it", async (kind) => {
      const tpl = await load(file);
      for (const seps of Object.values(TWO_SIDES)) {
        const deck = deckOf(seps, [1, 2].map((n) => `${text(n)}\n\n${VISUALS[kind](n)}`));
        const { visual, words } = whereIs(tpl, deck.slides[1]);
        for (const n of [1, 2]) {
          for (const word of [`見出し${n}`, `本文${n}`]) {
            const box = words(word)!;
            expect(Math.abs(box.x - visual(n)!.x), word).toBeLessThan(1);
            expect(box.y + box.h, word).toBeLessThanOrEqual(visual(n)!.y + 0.001);
          }
          expect(visual(n)!.h).toBeGreaterThan(kind === "table" ? 0.5 : 2); // a table takes the height of its rows
        }
        const silent = diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).filter((i) => i.slideIndex === 1).map((i) => i.id);
        expect(silent).not.toContain("visual-shadowed-content");
        expect(silent).not.toContain("figure-dropped");
      }
    });

    it("three cards / steps with a figure each: three columns, in order", async () => {
      const tpl = await load(file);
      for (const sep of ["card", "step"]) {
        const slide = deckOf([sep, sep, sep], [figure(1), `### 見出し2\n\n${figure(2)}`, figure(3)]).slides[1];
        const { visual, words } = whereIs(tpl, slide);
        expect(visual(1)!.x).toBeLessThan(visual(2)!.x);
        expect(visual(2)!.x).toBeLessThan(visual(3)!.x);
        expect(Math.abs(words("見出し2")!.x - visual(2)!.x)).toBeLessThan(1);
      }
    });
  });

  it.each(COMPANY)("a template with no compare layout uses its two columns: %s", async (path) => {
    const tpl = await loadTemplate(readFileSync(path));
    for (const seps of Object.values(TWO_SIDES)) {
      for (const kind of kinds) {
        const { visual, words } = whereIs(tpl, deckOf(seps, [1, 2].map((n) => `### 見出し${n}\n\n${VISUALS[kind](n)}`)).slides[1]);
        expect(visual(1)!.x).toBeLessThan(visual(2)!.x - 1);
        for (const n of [1, 2]) expect(Math.abs(words(`見出し${n}`)!.x - visual(n)!.x)).toBeLessThan(1);
      }
    }
  });
});

describe("#1140 nothing written in a column is lost", () => {
  const PITCH = BUNDLED.find((f) => f.includes("Pitch"))!;

  it("the PPTX and the preview both draw the headings, the sentences and both figures", async () => {
    const tpl = await load(PITCH);
    const deck = deckOf(["before", "after"], [1, 2].map((n) => `${text(n)}\n\n${figure(n)}`));
    const zip = await JSZip.loadAsync(await generatePptx(deck, tpl));
    const xml = await zip.file("ppt/slides/slide2.xml")!.async("string");
    const html = renderToStaticMarkup(<SlideCard slide={deck.slides[1]} slideIndex={1} layout={layoutOf(tpl, deck.slides[1])} masterBgColor={tpl.masterBgColor} masterBackgroundImage={tpl.masterBackgroundImage} masterDecorations={tpl.masterDecorations} masterImages={tpl.masterImages} themeColors={tpl.themeColors} themeFonts={tpl.themeFonts} scale={48} />);
    for (const word of ["見出し1", "本文1", "図印1", "見出し2", "本文2", "図印2"]) {
      expect(xml, word).toContain(word);
      expect(html, word).toContain(word);
    }
  });

  it("every image of the columns is an image, not leftover Markdown", () => {
    const slide = deckOf(["card", "card", "card"], [image(1), image(2), image(3)]).slides[1];
    expect(slideFigures(slide).map((f) => [f.kind, f.placeholderIdx])).toEqual([["image", "1"], ["image", "2"], ["image", "3"]]);
    expect(slide.placeholders.map((p) => p.idx)).toEqual(["15"]);
  });

  it.each([
    ["figures", ["before", "after"], [figure(1), figure(2)]],
    ["text over figures", ["compare", "compare"], [`${text(1)}\n\n${figure(1)}`, `${text(2)}\n\n${table(2)}`]],
    ["images in plain columns", ["col", "col"], [image(1), image(2)]],
    ["text beside an image", ["col", "col"], [text(1), image(2)]],
    ["text over images", ["col", "col"], [`${text(1)}\n\n${image(1)}`, `${text(2)}\n\n${image(2)}`]],
    ["two figures in one card", ["card", "card"], [`${figure(1)}\n\n${table(3)}`, text(2)]],
  ] as const)("reads back what it writes: %s", (_name, seps, cells) => {
    const deck = deckOf([...seps], [...cells]);
    const md = serializeMd(deck);
    for (const sep of new Set<string>(seps)) expect(md).toContain(`<!-- ${sep} -->`);
    const strip = (s: SlideIR) => ({ ...s, sourceLineStart: 0, sourceLineEnd: 0 });
    expect(strip(parseMd(md).slides[1])).toEqual(strip(deck.slides[1]));
    expect(serializeMd(parseMd(md))).toBe(md);
  });

  it("text and an image without separators are written back without separators", () => {
    const deck = parseMd(`# 題\n\n- 本文\n\n${image(1)}\n`);
    expect(serializeMd(deck)).not.toContain("<!-- col -->");
  });

  it("a second figure of one column never takes the next column's place: it is reported", async () => {
    const tpl = await load(PITCH);
    const deck = deckOf(["before", "after"], [`${figure(1)}\n\n${figure(3)}`, figure(2)]);
    const { visual } = whereIs(tpl, deck.slides[1]);
    expect(visual(1)!.x).toBeLessThan(visual(2)!.x);
    expect(visual(3)).toBeUndefined();
    expect(diagnoseDeck(deck, buildCatalog(tpl), tpl.layouts).map((i) => i.id)).toContain("figure-dropped");
  });

  it("the Before / After labels and arrow are drawn when both sides are figures", async () => {
    const tpl = await load(PITCH);
    const slide = deckOf(["before", "after"], [figure(1), figure(2)]).slides[1];
    const overlay = beforeAfterOverlay(slide, layoutOf(tpl, slide))!;
    expect(overlay.labels.map((l) => l.text)).toEqual(["Before", "After"]);
    expect(overlay.labels[0].rect.x).toBeLessThan(overlay.labels[1].rect.x);
  });

  it("the arrow stays halfway down the sides when they hold text and a figure", async () => {
    for (const path of [resolve(DIR, PITCH), COMPANY[1]]) {
      const tpl = await loadTemplate(readFileSync(path));
      const arrowY = (cells: string[]) => {
        const slide = deckOf(["before", "after"], cells).slides[1];
        const { rect } = beforeAfterOverlay(slide, layoutOf(tpl, slide))!.arrow!;
        return rect.y + rect.h / 2;
      };
      expect(arrowY([1, 2].map((n) => `${text(n)}\n\n${figure(n)}`))).toBeCloseTo(arrowY([figure(1), figure(2)]), 1);
    }
  });

  it("a slide without a visual, or with text and figures apart in plain columns, keeps the very same layout", async () => {
    const tpl = await load(PITCH);
    for (const cells of [[text(1), text(2)], [text(1), figure(2)]]) {
      const slide = deckOf(["col", "col"], cells).slides[1];
      const raw = tpl.layouts.find((l) => l.name === autoSelectLayout(slide, 1, 3, buildCatalog(tpl)))!;
      expect(withColumnFigures(slide, raw)).toBe(raw);
    }
  });
});
