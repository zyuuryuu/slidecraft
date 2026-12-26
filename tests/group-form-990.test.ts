/** group-form-990.test.ts — #990: KPI・手順・カード・比較を項目ごとの欄で直す。直した所の Markdown だけが変わる。 */
import { describe, it, expect } from "vitest";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { readGroupItem, writeGroupItem, setGroupItem, moveGroupItem, deleteGroupItem, addGroupItem, setCurrentStep, groupItemCount, type GroupField, type BodyMode } from "../src/engine/group-form";
import type { SlideIR } from "../src/engine/slide-schema";

const slideOf = (md: string) => parseMd(md).slides[0];
const mdOf = (s: SlideIR) => serializeMd({ slides: [s] });
const paras = (s: SlideIR, n: number) => s.placeholders.find((p) => p.idx === String(n))?.paragraphs ?? [];
const item = (s: SlideIR, n: number) => readGroupItem(s.groupKind, paras(s, n));
const edit = (s: SlideIR, n: number, f: GroupField, text: string, mode?: BodyMode) => setGroupItem(s, n, writeGroupItem(s.groupKind, paras(s, n), f, text, mode));

const KPI = "# 数字\n\n<!-- kpi -->\n### 売上\n120 億円\n前年比 +12%\n\n<!-- kpi -->\n### 利益\n40 億円\n過去最高\n\nTakeaway: 好調\n";
const STEP = "# 手順\n\n<!-- step -->\n### 選ぶ\n- 内蔵\n  - 6 本\n- 会社\n\n<!-- step * -->\n### 頼む\n- 原稿\n\n<!-- step -->\n### 配る\n- 書き出す\n";

describe("読む", () => {
  it("KPI は名前・値・補足", () => {
    expect(item(slideOf(KPI), 1)).toEqual({ heading: "売上", value: "120 億円", body: "前年比 +12%", mode: "plain" });
  });
  it("手順は見出しと内容。箇条書きの記号は付かず、字下げは残る", () => {
    expect(item(slideOf(STEP), 1)).toEqual({ heading: "選ぶ", body: "内蔵\n  6 本\n会社", mode: "bullets" });
  });
  it("文と箇条書きが混ざる・番号つきは、記号つきのまま", () => {
    const s = slideOf("# T\n\n<!-- card -->\n### A\n前置き\n- x\n\n<!-- card -->\n### B\n1. x\n2. y\n");
    expect(item(s, 1)).toEqual({ heading: "A", body: "前置き\n- x", mode: "mixed" });
    expect(item(s, 2)).toEqual({ heading: "B", body: "1. x\n2. y", mode: "mixed" });
  });
  it("見出しが無い項目も読める", () => {
    expect(item(slideOf("# T\n\n<!-- card -->\n- x\n\n<!-- card -->\n### B\n"), 1)).toEqual({ heading: "", body: "x", mode: "bullets" });
  });
  it("見出しが 2 つ、文の下に見出しがある項目は、項目の形に合わない", () => {
    expect(item(slideOf("# T\n\n<!-- card -->\n### A\n- x\n### A2\n- y\n\n<!-- card -->\n### B\n"), 1)).toBeNull();
    expect(item(slideOf("# T\n\n<!-- card -->\n文\n### A\n\n<!-- card -->\n### B\n"), 1)).toBeNull();
  });
});

describe("書く: 直した行だけが変わる", () => {
  it("KPI の値だけを直すと、Markdown のその 1 行だけが変わる", () => {
    expect(mdOf(edit(slideOf(KPI), 1, "value", "150 億円"))).toBe(KPI.replace("120 億円", "150 億円"));
  });
  it("名前・補足・見出し・内容", () => {
    expect(mdOf(edit(slideOf(KPI), 2, "heading", "営業利益"))).toBe(KPI.replace("### 利益", "### 営業利益"));
    expect(mdOf(edit(slideOf(KPI), 2, "body", "過去最高\n3 年連続", "plain"))).toBe(KPI.replace("過去最高", "過去最高\n3 年連続"));
    expect(mdOf(edit(slideOf(STEP), 1, "body", "内蔵\n  6 本\n会社\n自作"))).toBe(STEP.replace("- 会社", "- 会社\n- 自作"));
  });
  it("同じ文字を書き戻すと、段落も Markdown も変わらない", () => {
    const LOOSE = "# T\n\n<!-- card -->\n### A\n\n- x\n- **y**\n\n<!-- card -->\n### B\n\n文 1\n\n文 2\n";
    for (const md of [KPI, STEP, LOOSE]) {
      const s = slideOf(md);
      for (let n = 1; n <= groupItemCount(s); n++) {
        const it = item(s, n)!;
        for (const [f, text] of [["heading", it.heading], ["value", it.value], ["body", it.body]] as [GroupField, string | undefined][]) {
          if (text !== undefined) expect(edit(s, n, f, text, it.mode)).toEqual(s);
        }
      }
    }
  });
  it("KPI の値を消しても、補足は値に繰り上がらない（読み直しても同じ）", () => {
    const s = edit(slideOf(KPI), 1, "value", "");
    expect(item(s, 1)).toMatchObject({ value: "", body: "前年比 +12%" });
    expect(item(slideOf(mdOf(s)), 1)).toMatchObject({ heading: "売上", value: "", body: "前年比 +12%" });
  });
  it("空の値に補足だけ書いても、補足は値にならない", () => {
    const s = edit(addGroupItem(slideOf(KPI)), 3, "body", "注", "plain");
    expect(item(s, 3)).toMatchObject({ value: "", body: "注" });
  });
  it("内容に `### ` を打っても項目は割れない。貼り付けた `- ` は 1 項目になる", () => {
    expect(item(edit(slideOf(STEP), 2, "body", "### x", "plain"), 2)).toMatchObject({ heading: "頼む", body: "x" });
    expect(item(edit(slideOf(STEP), 2, "body", "- a\n- b"), 2)).toMatchObject({ body: "a\nb", mode: "bullets" });
  });
  it("全部消した項目は並びに残る", () => {
    let s = edit(slideOf(STEP), 3, "heading", "");
    s = edit(s, 3, "body", "");
    expect(groupItemCount(s)).toBe(3);
  });
});

describe("項目の追加・削除・並べ替え", () => {
  it("並べ替えは中身ごと入れ替わり、`step *` も付いていく", () => {
    const s = moveGroupItem(slideOf(STEP), 2, -1);
    expect(mdOf(s)).toBe("# 手順\n\n<!-- step * -->\n### 頼む\n- 原稿\n\n<!-- step -->\n### 選ぶ\n- 内蔵\n  - 6 本\n- 会社\n\n<!-- step -->\n### 配る\n- 書き出す\n");
    expect(moveGroupItem(s, 1, 1)).toEqual(expect.objectContaining({ currentSteps: [2] }));
    expect(moveGroupItem(s, 1, -1)).toBe(s);
    expect(moveGroupItem(s, 3, 1)).toBe(s);
  });
  it("削除は後ろを詰め、消した手順の `step *` も消える", () => {
    const s = deleteGroupItem(slideOf(STEP), 1);
    expect(s.currentSteps).toEqual([1]);
    expect(mdOf(s)).toBe("# 手順\n\n<!-- step * -->\n### 頼む\n- 原稿\n\n<!-- step -->\n### 配る\n- 書き出す\n");
    expect(deleteGroupItem(s, 1)).not.toHaveProperty("currentSteps");
  });
  it("追加は末尾に空の項目。9 つを超えては足さない", () => {
    let s = addGroupItem(slideOf(KPI));
    expect(groupItemCount(s)).toBe(3);
    for (let i = 0; i < 9; i++) s = addGroupItem(s);
    expect(groupItemCount(s)).toBe(9);
  });
  it("項目の中の図も一緒に動く", () => {
    const s = slideOf("# T\n\n<!-- card -->\n### A\n- 1\n\n<!-- card -->\n| a | b |\n|---|---|\n| 1 | 2 |\n");
    const moved = moveGroupItem(s, 2, -1);
    expect(moved.table?.placeholderIdx).toBe("1");
    expect(item(moved, 2)?.heading).toBe("A");
    expect(moveGroupItem(moved, 1, 1)).toEqual(s);
  });
  it("今ここの切り替え", () => {
    const s = slideOf(STEP);
    expect(setCurrentStep(s, 3, true).currentSteps).toEqual([2, 3]);
    expect(setCurrentStep(s, 2, false)).not.toHaveProperty("currentSteps");
    expect(mdOf(setCurrentStep(s, 2, false))).toBe(STEP.replace("step *", "step"));
  });
});
