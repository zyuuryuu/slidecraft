/**
 * #1184 — a KPI written the usual Markdown way (`### name`, blank line, `**10%**`) left the number box empty: the blank line
 * was taken for the number, and the number went small into the note. The form writes "no number, only a note" with a blank
 * line as well, so the slide and the form must read the same line as the number (R8).
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { loadTemplate, autoSelectLayout, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { slideBindingPlan } from "../src/engine/group-binding";
import { detectGroups, kpiValueSlot } from "../src/engine/group-layout";
import { readGroupItem, writeGroupItem, setGroupItem, type GroupField } from "../src/engine/group-form";
import { drawnSlide } from "../src/engine/group-draw";
import type { DeckIR, Paragraph } from "../src/engine/slide-schema";

const DIR = resolve(__dirname, "../public/templates/slide");
const BUNDLED = readdirSync(DIR).filter((f) => f.endsWith("_TemplateOnly.pptx"));
const textOf = (p: Paragraph) => p.segments.map((s) => s.text).join("");
const deck = (item: string, count = 3) => `# 表紙\n## 副題\n\n---\n\n# 数字\n\n${Array.from({ length: count }, () => `<!-- kpi -->\n${item}`).join("\n\n")}\n\n---\n\n# 終わり\n\n- 終\n`;

/** What the first KPI's number box shows, and everything else the slide shows. */
function drawn(tpl: TemplateData, ir: DeckIR) {
  const slide = ir.slides[1];
  const layout = findSlideLayout(tpl, slide, autoSelectLayout(slide, 1, 3, buildCatalog(tpl)))!;
  const shape = detectGroups(layout)!;
  const box = kpiValueSlot(shape, shape.groups[0], layout)!.phIdx;
  const all = slideBindingPlan(slide, layout).assignments.map((a) => ({ idx: a.placeholder.idx, lines: a.content.content.paragraphs.map(textOf) }));
  return { number: all.find((a) => a.idx === box)?.lines.join("|") ?? "", rest: all.filter((a) => a.idx !== box).flatMap((a) => a.lines) };
}
const item = (md: string) => parseMd(deck(md)).slides[1].placeholders.find((p) => p.idx === "1")!.paragraphs;
const form = (md: string) => { const { value, body } = readGroupItem("kpi", item(md))!; return { value, body }; };

const NUMBERS = ["**10%**", "10%", "- **4.2 億円**", "+12.5pt", "¥1,200", "約 3 倍", "第 1 位", "−18%", "**過去最高**"];
const NOTES = ["補足の文です", "前年より増えた", "2026 年 4 月に始めた新しい制度の利用者を数えたもの"];

describe.each(BUNDLED)("%s (#1184)", (file) => {
  const tpl = loadTemplate(readFileSync(resolve(DIR, file)));
  it.each([2, 3, 4])("%i KPIs: a number under a blank line is in the number box", async (count) => {
    for (const n of NUMBERS) {
      const plain = drawn(await tpl, parseMd(deck(`### 指標\n${n}\n\n補足`, count)));
      expect(plain.number).not.toBe("");
      expect(drawn(await tpl, parseMd(deck(`### 指標\n\n${n}\n\n補足`, count)))).toEqual(plain);
    }
  });

  it("a note under a blank line is not a number", async () => {
    for (const n of NOTES) {
      const got = drawn(await tpl, parseMd(deck(`### 指標\n\n${n}`)));
      expect(got.number).toBe("");
      expect(got.rest).toContain(n);
    }
  });
});

describe("the form reads the same line (#1184)", () => {
  it.each(NUMBERS)("%s", (n) => {
    expect(form(`### 指標\n\n${n}\n\n補足`)).toEqual(form(`### 指標\n${n}\n\n補足`));
    expect(form(`### 指標\n\n${n}\n\n補足`).value).not.toBe("");
  });
  it.each(NOTES)("%s", (n) => expect(form(`### 指標\n\n${n}`)).toEqual({ value: "", body: n }));

  /** Edit one field, write the Markdown, read it back: the fields hold what was typed. */
  const edit = (md: string, field: GroupField, text: string) => {
    const ir = parseMd(deck(md));
    const slide = setGroupItem(ir.slides[1], 1, writeGroupItem("kpi", item(md), field, text, "plain"));
    const back = parseMd(serializeMd({ ...ir, slides: [ir.slides[0], slide, ir.slides[2]] }));
    const { heading, value, body } = readGroupItem("kpi", back.slides[1].placeholders.find((p) => p.idx === "1")!.paragraphs)!;
    return { heading, value, body };
  };
  it.each(["### 指標\n10%\n\n補足", "### 指標\n\n10%\n\n補足", "### 指標\n10%\n20 件", "### 指標\n\n10%\n**太字の補足**"])("each field holds what was typed: %j", (md) => {
    const was = { heading: "指標", ...form(md) };
    for (const text of ["", "高い", "35%", "**最多**"]) expect(edit(md, "value", text)).toEqual({ ...was, value: text });
    for (const text of ["", "20 件", "**強い**", "長い説明の文です"]) expect(edit(md, "body", text)).toEqual({ ...was, body: text });
    expect(edit(md, "heading", "別名")).toEqual({ ...was, heading: "別名" });
  });
  it("a note that looks like a number stays a note when there is no number", () => {
    expect(edit("### 指標\n\n補足の文です", "body", "20 件")).toEqual({ heading: "指標", value: "", body: "20 件" });
    expect(edit("### 指標", "body", "20 件")).toEqual({ heading: "指標", value: "", body: "20 件" });
  });
});

it("a template without a KPI layout draws the number under a blank line too (group-draw, #1184)", async () => {
  const tpl = await loadTemplate(readFileSync(resolve(__dirname, "fixtures/templates/Twin_Bunka93897601_TemplateOnly.pptx")));
  const shown = (md: string) => {
    const slide = parseMd(deck(md)).slides[1];
    const layout = tpl.layouts.find((l) => l.name === autoSelectLayout(slide, 1, 3, buildCatalog(tpl)))!;
    return drawnSlide(slide, layout).code?.content;
  };
  for (const n of NUMBERS) {
    expect(shown(`### 指標\n\n${n}\n\n補足`)).toBe(shown(`### 指標\n${n}\n\n補足`));
    expect(shown(`### 指標\n${n}\n\n補足`)).toContain("<h2");
  }
  expect(shown("### 指標\n\n補足の文です")).not.toContain("<h2");
});
