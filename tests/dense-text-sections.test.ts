/**
 * dense-text-sections.test.ts — 長い文のページの部品：注記の移動、見出しごとの列、テンプレートの次の段の文字、表の列幅。
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { denseStyles } from "../src/engine/dense-text";
import { isFootNote, withFootNotes } from "../src/engine/foot-notes";
import { drawnSlide } from "../src/engine/group-draw";
import { parseMd } from "../src/engine/md-parser";
import { linesIn, lowestColumns } from "../src/engine/table-columns";
import { bindContentByRole } from "../src/engine/placeholder-binding";
import { buildCatalog } from "../src/engine/template-catalog";
import { autoSelectLayout, loadTemplate } from "../src/engine/template-loader";
import { slideFigures } from "../src/engine/slide-figures";
import { bodyPlaceholders } from "../src/engine/visual-placement";

const DIR = resolve(__dirname, "../public/templates/slide");
const FILES = readdirSync(DIR).filter((f) => f.endsWith(".pptx")).sort();
const load = (f: string) => loadTemplate(new Uint8Array(readFileSync(resolve(DIR, f))));
const slideOf = (md: string) => parseMd(`# 表紙\n\n---\n\n# 題名\n\n${md}\n\n---\n\n# 次`).slides[1];
const textOf = (s: ReturnType<typeof slideOf>, idx: string) => s.placeholders.find((p) => p.idx === idx)?.paragraphs.map((p) => p.segments.map((x) => x.text).join("")) ?? [];

describe("注記は出典の欄へ", () => {
  it("本文の終わりの ※ の行だけを、出典の前に移す", () => {
    const s = withFootNotes(slideOf("- 本文\n\n※ 単位は億円\n\nSource: 社内資料"));
    expect(textOf(s, "source")).toEqual(["※ 単位は億円", "出典：社内資料"]);
    expect(textOf(s, "1").filter(Boolean)).toEqual(["本文"]);
  });
  it("注記が無い、または文の途中にあるスライドは同じもの", () => {
    for (const md of ["- 本文", "※ 先頭の注意\n\n- 本文", "※ 注記だけ"]) { const s = slideOf(md); expect(withFootNotes(s)).toBe(s); }
  });
  it("文が注記だけのページでは、表が文の列に詰まり、消えない", () => {
    const s = withFootNotes(slideOf("| a | b |\n|---|---|\n| 1 | 2 |\n\n※ 単位は件"));
    expect(slideFigures(s).map((f) => f.placeholderIdx)).toEqual(["1"]);
    expect(textOf(s, "source")).toEqual(["※ 単位は件"]);
  });
  it("箇条書きや見出しは注記にしない", () => {
    const p = slideOf("- ※ 箇条書き").placeholders.find((x) => x.idx === "1")!.paragraphs[0];
    expect(isFootNote(p)).toBe(false);
  });
});

describe("見出しのある長い文", () => {
  const block = (n: number) => `### 見出し${n}\n${["受注の入力は電話と紙で受けた注文を人が写している", "写し間違いは月に三百件あり、直す手間が毎日かかっている", "担当者の残業は月に四十五時間を超えている"].map((t) => `- ${t}`).join("\n")}`;
  it.each(FILES)("%s: 3 つの見出しは 1 枚の中で列に分かれ、文は 1 つも減らない", async (f) => {
    const t = await load(f), stored = slideOf([1, 2, 3].map(block).join("\n\n"));
    const layout = findSlideLayout(t, stored, autoSelectLayout(stored, 1, 3, buildCatalog(t)))!;
    const s = drawnSlide(stored, layout);
    const bound = bindContentByRole(s, layout.placeholders);
    const inBox = (idx: string) => bound.get(idx)?.paragraphs.map((p) => p.segments.map((x) => x.text).join("")) ?? [];
    const all = bodyPlaceholders(layout.placeholders).flatMap((p) => inBox(p.idx)).join("\n");
    for (const n of [1, 2, 3]) expect(all).toContain(`見出し${n}`);
    expect(all.match(/残業は月に/g)).toHaveLength(3);
    const tops = bodyPlaceholders(layout.placeholders).filter((p) => inBox(p.idx).some((x) => /見出し/.test(x))).map((p) => p.style);
    // 横に並ぶ（上端がそろう）か、幅の狭い本文では行に並ぶ（左端がそろう）
    if (tops.length === 3) expect(Math.min(new Set(tops.map((s) => s.y.toFixed(2))).size, new Set(tops.map((s) => s.x.toFixed(2))).size)).toBe(1);
  });
  it("短い文のページは分けない", async () => {
    const t = await load(FILES[0]), stored = slideOf("### 見出し\n- 短い文\n\n### 次\n- 短い文");
    const layout = findSlideLayout(t, stored, autoSelectLayout(stored, 1, 3, buildCatalog(t)))!;
    expect(layout.sectionsOf).toBeUndefined();
  });
});

describe("本文の次の段の文字の大きさ", () => {
  it("テンプレートの段の大きさだけを使い、12pt より小さくしない", () => {
    const out = denseStyles({ x: 0, y: 0, w: 5, h: 4, fontSize: 20, levelFontSizes: [18, 16, 14] } as never) as unknown as { fontSize: number }[];
    expect(out.map((s) => s.fontSize)).toEqual([18, 16, 14]);
    for (const s of out) { expect(s.fontSize).toBeGreaterThanOrEqual(12); }
  });
});

describe("表の列幅", () => {
  const cell = (row: number, col: number, em: number, word = 2) => ({ row, col, colSpan: 1, rowSpan: 1, em, word });
  it("文の長い列に広く配り、表をいちばん低くする", () => {
    const cells = [cell(0, 0, 4), cell(0, 1, 60), cell(1, 0, 4), cell(1, 1, 30)];
    const w = lowestColumns(cells, 2, 40, 1)!;
    expect(w[1]).toBeGreaterThan(w[0] * 2);
    expect(w[0]).toBeGreaterThanOrEqual(5); // 短い列は折り返さない
    expect(linesIn(4, w[0] - 1)).toBe(1);
  });
});

describe("列幅の配り方（table-columns）", () => {
  it("折らない語ばかりで幅がぎりぎりでも、どの列も最小幅より狭くならない", () => {
    const cell = (col: number, em: number, word: number) => ({ row: 0, col, colSpan: 1, rowSpan: 1, em, word });
    const words = [7, 5, 2, 11.75];
    const cells = [...words.map((w, i) => cell(i, w, w)), cell(4, 10, 2)];
    const min = words.reduce((n, w) => n + w * 1.06 + 0.4, 0) + 2.52;
    const widths = lowestColumns(cells, 5, min + 0.05, 1)!;
    words.forEach((w, i) => expect(widths[i]).toBeGreaterThanOrEqual(w));
    expect(widths[4]).toBeGreaterThan(2);
    expect(widths.reduce((a, b) => a + b, 0)).toBeCloseTo(min + 0.05, 5);
  });
});
