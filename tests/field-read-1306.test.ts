/** field-read-1306.test.ts — #1306: 「2. 課題」のような題名を直しても、番号や記号は書いたまま（フォームと AI の setField）。 */
import { describe, it, expect } from "vitest";
import { applyFieldEdit } from "../src/engine/placeholder-binding";
import { applyFieldEditOps } from "../src/engine/field-edit-ops";
import { readFieldText } from "../src/engine/field-read";
import { paragraphsToText } from "../src/engine/field-text";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";

const MD = "# 2. 課題\n\n> 3) 補足\n\n- 甲\n\nTakeaway: 4. 結論\n";
describe("題名・副題・結論の行頭の番号と記号", () => {
  const slide = parseMd(MD).slides[0];
  it.each([["15", "2. 課題と対策"], ["15", "- 線で始まる題名"], ["15", "### 題名"], ["15", "**太字**の 5. 題名"], ["16", "3) 補足の続き"], ["callout", "4. 結論の続き"]])("idx %s に %j", (idx, text) => {
    expect(slide.placeholders.some((p) => p.idx === idx)).toBe(true);
    const form = { ...slide, placeholders: applyFieldEdit(slide.placeholders, idx, readFieldText(idx, text)) };
    const got = form.placeholders.find((p) => p.idx === idx)!.paragraphs;
    expect(paragraphsToText(got)).toBe(text);
    expect(applyFieldEditOps(slide, [{ op: "setField", idx, text }]).slide).toEqual(form);
    // 書き出して読み直しても同じ。変わるのはその 1 行だけ
    expect(parseMd(serializeMd({ slides: [form] })).slides[0].placeholders.find((p) => p.idx === idx)!.paragraphs).toEqual(got);
    const [a, b] = [serializeMd({ slides: [slide] }), serializeMd({ slides: [form] })].map((s) => s.split("\n"));
    expect(b.filter((l, i) => l !== a[i])).toHaveLength(1);
  });
  it("本文は今までどおり一覧として読む", () => {
    expect(readFieldText("1", "- 甲\n1. 乙")).toMatchObject([{ bullet: true }, { bullet: true, ordered: true }]);
  });
});
