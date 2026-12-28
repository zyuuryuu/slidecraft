/**
 * #1179 — a column written as `### heading`, blank line, text: the heading moves to the layout's own heading box, and the
 * blank line that stood under it stayed as an empty first paragraph of the body box (one line lost, on every template).
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { loadTemplate, autoSelectLayout } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { slideBindingPlan } from "../src/engine/group-binding";
import type { Paragraph } from "../src/engine/slide-schema";

const DIR = resolve(__dirname, "../public/templates/slide");
const BUNDLED = readdirSync(DIR).filter((f) => f.endsWith("_TemplateOnly.pptx"));
const textOf = (p: Paragraph) => p.segments.map((s) => s.text).join("");
const deck = (kinds: string[], cell: (n: number) => string) => `# 表紙\n## 副題\n\n---\n\n# 比べる\n\n${kinds.map((k, i) => `<!-- ${k} -->\n${cell(i + 1)}`).join("\n\n")}\n\n---\n\n# 終わり\n\n- 終\n`;
/** The text of every box the middle slide fills, one list of lines a box. */
async function boxes(file: string, md: string): Promise<string[][]> {
  const tpl = await loadTemplate(readFileSync(resolve(DIR, file)));
  const slide = parseMd(md).slides[1];
  const layout = findSlideLayout(tpl, slide, autoSelectLayout(slide, 1, 3, buildCatalog(tpl)))!;
  return [...slideBindingPlan(slide, layout).assignments].map((a) => a.content.content.paragraphs.map(textOf));
}

describe.each(BUNDLED)("%s (#1179)", (file) => {
  it.each([[["compare", "compare"]], [["before", "after"]], [["card", "card", "card"]], [["step", "step", "step"]]])("%j: the body box starts with the text, not with the blank line under the heading", async (kinds) => {
    const got = await boxes(file, deck(kinds, (n) => `### 見出し${n}\n\n- 本文${n}\n\n次の段落${n}`));
    kinds.forEach((_, i) => {
      const body = got.find((b) => b.includes(`本文${i + 1}`))!;
      // One box for the whole item: the heading is still over the blank line, which stays as the author's spacing.
      if (body.includes(`見出し${i + 1}`)) expect(body[0]).toBe(`見出し${i + 1}`);
      else expect(body).toEqual([`本文${i + 1}`, "", `次の段落${i + 1}`]); // a blank line inside the text stays
    });
  });

  it("kpi: the note starts with its text; a blank line in place of the number still means no number", async () => {
    const got = await boxes(file, deck(["kpi", "kpi", "kpi"], (n) => (n < 3 ? `### 指標${n}\n${n}0%\n\n補足${n}` : `### 指標${n}\n\n補足${n}`)));
    for (const n of [1, 2]) expect(got.some((b) => b[0] === `${n}0%`)).toBe(true);
    for (const n of [1, 2, 3]) expect(got.find((b) => b.includes(`補足${n}`))![0]).not.toBe("");
    expect(got).toContainEqual([""]); // the third number box
  });
});

it("the Markdown written back keeps the blank line (#1179)", () => {
  const ir = parseMd(deck(["compare", "compare"], (n) => `### 見出し${n}\n\n- 本文${n}`));
  expect(parseMd(serializeMd(ir)).slides[1].placeholders).toEqual(ir.slides[1].placeholders);
  expect(serializeMd(ir)).toContain("### 見出し1\n\n- 本文1");
});
