/**
 * marker-before-title-1137.test.ts — #1137: `<!-- kpi -->` などの印を題名より前に書いても、1 つ目の項目が消えない。
 */
import { describe, it, expect } from "vitest";
import { parseMd, parseMdReport } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";

const read = (slide: string) => {
  const { deck, notices } = parseMdReport(`# 表紙\n\n---\n\n${slide}\n\n---\n\n# 次\n\n- a`);
  const s = deck.slides[1];
  const text = (idx: string) => s.placeholders.find((p) => p.idx === idx)?.paragraphs.map((p) => p.segments.map((x) => x.text).join("")).filter(Boolean).join("|");
  return { slide: s, cells: ["1", "2", "3"].map(text).filter(Boolean), title: text("15"), subtitle: text("16"), notices };
};
const A = "### 売上\n\n- 12%", B = "### 費用\n\n- 5%";

describe("#1137 題名より前の印", () => {
  it.each(["kpi", "card", "step", "compare", "col"])("%s: 1 つ目の項目の始まりとして読む", (m) => {
    const r = read(`<!-- ${m} -->\n# 題名\n\n> 副題\n\n${A}\n\n<!-- ${m} -->\n${B}`);
    expect(r).toMatchObject({ title: "題名", subtitle: "副題", cells: ["売上|12%", "費用|5%"], notices: [] });
    expect(parseMd(serializeMd({ slides: [r.slide] })).slides[0].placeholders).toEqual(r.slide.placeholders);
  });

  it("印が題名の前にしか無ければ、項目は 1 つ", () => {
    expect(read(`<!-- kpi -->\n# 題名\n\n${A}`)).toMatchObject({ cells: ["売上|12%"], notices: [] });
  });

  it("今の手順の印（step *）も効く", () => {
    expect(read(`<!-- step * -->\n# 題名\n\n${A}\n\n<!-- step -->\n${B}`).slide.currentSteps).toEqual([1]);
  });

  it("題名の後にすぐ印があれば、空の項目を足さない", () => {
    expect(read(`<!-- kpi -->\n# 題名\n\n<!-- kpi -->\n${A}\n\n<!-- kpi -->\n${B}`).cells).toEqual(["売上|12%", "費用|5%"]);
  });

  it("印が題名の後だけなら、その前の本文は今までどおり知らせる", () => {
    const r = read(`# 題名\n\n前置き\n\n<!-- kpi -->\n${A}`);
    expect(r.cells).toEqual(["売上|12%"]);
    expect(r.notices).toHaveLength(1);
  });
});
