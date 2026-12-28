/** marked-card.test.ts — `<!-- compare * -->` / `<!-- card * -->`: the option or card set off from the others (as `step *`). */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { takesMark, matchSeparator } from "../src/engine/md-separators";
import { groupItemCount, moveGroupItem, setCurrentStep } from "../src/engine/group-form";
import { drawnSlide } from "../src/engine/group-draw";
import { groupCellOverlay } from "../src/engine/group-binding";
import { loadTemplate, type LayoutInfo } from "../src/engine/template-loader";
import { contrastRatio, layoutBlockBox, planLayoutBlock } from "../src/engine/layout-block-paint";

const deck = (kind: string, mark = " *") => `# 表紙\n\n---\n\n# 3つの案\n\n<!-- ${kind} -->\n### 一斉\n- 6,000万円\n\n<!-- ${kind}${mark} -->\n### 2拠点ずつ\n- 1,800万円\n\n<!-- ${kind} -->\n### 今のまま\n- 0円\n`;
const slideOf = (md: string) => parseMd(md).slides[1];
const oneBody = {
  index: 1, name: "タイトルとコンテンツ", decorations: [], images: [], staticTexts: [],
  placeholders: [["0", "title", 0.4, 0.85], ["1", "body", 1.6, 4.95]].map(([idx, type, y, h]) => ({ idx, type, name: type, shapeXml: "", style: { x: 0.7, y, w: 11.93, h, fontSize: 20, fontColor: "000000" } })),
} as unknown as LayoutInfo;

describe("`*` on a comparison or a card", () => {
  it.each(["compare", "card"])("%s: read, written back unchanged, and moved with its item", (kind) => {
    const md = deck(kind);
    const s = slideOf(md);
    expect(s.currentSteps).toEqual([2]);
    expect(serializeMd(parseMd(md))).toContain(`<!-- ${kind} * -->\n### 2拠点ずつ`);
    expect(moveGroupItem(s, 2, -1).currentSteps).toEqual([1]);
    expect(groupItemCount(s)).toBe(3);
    expect(setCurrentStep(s, 2, false).currentSteps).toBeUndefined();
  });

  it("the kinds are the ones the reader takes the mark on", () => {
    for (const k of ["col", "kpi", "step", "card", "compare", "before", "after"]) expect(matchSeparator(`<!-- ${k} * -->`) !== null).toBe(takesMark(k));
  });

  it("drawn on a template with no layout for it: a frame, and the other options' bands turn pale", () => {
    const code = (md: string) => drawnSlide(slideOf(md), oneBody).code!.content;
    const marked = code(deck("compare"));
    expect(marked.match(/border:3px solid var\(--accent1\)/g)).toHaveLength(1);
    expect(marked.match(/background:color-mix\(in srgb, var\(--accent1\) 35%, white\)/g)).toHaveLength(2);
    expect(marked.match(/background:var\(--accent1\)/g)).toHaveLength(1);
    expect(code(deck("compare", "")).match(/background:var\(--accent1\)/g)).toHaveLength(3);
    expect(code(deck("card")).match(/border:3px solid var\(--accent1\)/g)).toHaveLength(1);
  });

  it("drawn cards start at the top of the body and end a little under their text, not at a fixed height", () => {
    for (const kind of ["card", "compare"]) {
      const code = drawnSlide(slideOf(deck(kind)), oneBody).code!.content;
      expect(code).not.toMatch(/^<div style="padding/);
      const drawn = Number(/height:(\d+)px/.exec(code)![1]) / 96;
      const natural = planLayoutBlock(code.replace(/height:\d+px; /, ""), layoutBlockBox(oneBody.placeholders[1]), { basePt: 20, checkContrast: false }).laid.kids[0].h;
      expect(drawn).toBeGreaterThanOrEqual(natural);
      expect(drawn).toBeLessThanOrEqual(natural * 1.15);
    }
  });

  const DIR = resolve(__dirname, "../public/templates/slide");
  it.each(readdirSync(DIR).filter((f) => f.endsWith(".pptx")))("on a bundled template: one frame, along the edge of the card it paints (%s)", async (file) => {
    const t = await loadTemplate(readFileSync(resolve(DIR, file)));
    for (const [kind, names] of [["card", ["Summary.3Block.Equal", "Column.3Body.Equal"]], ["compare", ["Compare.2Option.Versus"]]] as const) {
      const s = slideOf(deck(kind));
      for (const layout of t.layouts.filter((l) => (names as readonly string[]).includes(l.name))) {
        const { frames } = groupCellOverlay(s, layout);
        expect(frames, layout.name).toHaveLength(1);
        const [f] = frames;
        const panel = layout.decorations.find((d) => d.x === f.x && d.y === f.y && d.w === f.w && d.h === f.h);
        if (layout.name !== "Column.3Body.Equal") expect(panel, layout.name).toBeDefined(); // plain columns: a frame around the column
        if (panel) expect(contrastRatio(f.color, panel.color), layout.name).toBeGreaterThanOrEqual(3);
        expect(groupCellOverlay({ ...s, currentSteps: undefined }, layout).frames).toEqual([]);
      }
    }
  });
});
