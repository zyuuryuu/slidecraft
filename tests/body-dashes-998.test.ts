/**
 * body-dashes-998.test.ts — #998: 本文の欄に `---` だけの行を打つと、書き出して読み直したときに
 * そこがスライドの区切りになり、1 枚が 2 枚に割れていた。書き出し側が `>---` と書く。読み込みは
 * もともとこの行を本文の `---` と読むので、読み込みの規則（既存の原稿の読み方）は変えない。
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd, type SerializeTemplate } from "../src/engine/md-serializer";
import { textToParagraphs, paragraphsToText } from "../src/engine/field-text";
import { loadTemplate } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import type { DeckIR, SlideIR } from "../src/engine/slide-schema";

const root = resolve(__dirname, "..");
const loaded = await loadTemplate(readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")));
const tpl: SerializeTemplate = { catalog: buildCatalog(loaded), layouts: loaded.layouts };

/** フォームで idx の欄に text を打ったあとのデッキ（前後に別のスライドを置く）。 */
function typed(md: string, idx: string, text: string): DeckIR {
  const deck = parseMd(`# 最初\n\n本文\n\n---\n\n${md}\n\n---\n\n# 最後\n\n本文`);
  expect(deck.slides).toHaveLength(3);
  const slide = deck.slides[1];
  slide.placeholders = [...slide.placeholders.filter((p) => p.idx !== idx), { idx, paragraphs: textToParagraphs(text) }]
    .sort((a, b) => Number(a.idx) - Number(b.idx));
  return deck;
}
const texts = (s: SlideIR) =>
  Object.fromEntries(s.placeholders.map((p) => [p.idx, paragraphsToText(p.paragraphs)]));

const CASES: [string, string, string, string][] = [
  ["本文", "# 題\n\n元", "1", "前\n---\n後"],
  ["本文の先頭（副題と読まれない）", "# 題\n\n元", "1", "---\n後"],
  ["本文が --- だけ", "# 題\n\n元", "1", "---"],
  ["空白つき・連続", "# 題\n\n元", "1", "前\n --- \n---\n後"],
  ["箇条書きの間", "# 題\n\n元", "1", "- a\n---\n- b"],
  ["2 列", "# 題\n\n<!-- col -->\n左\n\n<!-- col -->\n右", "2", "前\n---\n後"],
  ["カード", "# 題\n\n<!-- card -->\n### A\n左\n\n<!-- card -->\n### B\n右", "1", "### A\n---\n後"],
  ["手順", "# 題\n\n<!-- step -->\n左\n\n<!-- step -->\n右", "2", "---"],
  ["図のある本文", "# 題\n\n元\n\n```diagram\nnodes:\n  - id: a\n    label: A\n```", "1", "前\n---\n後"],
  ["引用", "<!-- quote -->\n# 題\n\n元\n\n— 話し手", "1", "前\n---\n後"],
];

describe.each([["テンプレ無し", undefined], ["テンプレあり", tpl]] as const)("#998 — `---` を打っても割れない（%s）", (_n, t) => {
  it.each(CASES)("%s", (_c, md, idx, text) => {
    const deck = typed(md, idx, text);
    const before = texts(deck.slides[1]);
    const out = serializeMd(deck, t);
    const back = parseMd(out);
    expect(back.slides).toHaveLength(3);
    const trimmed = Object.fromEntries(Object.entries(before).map(([k, v]) => [k, v.replace(/^ --- $/m, "---")]));
    expect(texts(back.slides[1])).toEqual(trimmed);
    expect(serializeMd(back, t)).toBe(out); // もう一度書いても同じ
  });
});

describe("#998 — 変えないもの", () => {
  it("閉じた ``` の中の `---` はそのまま書く", () => {
    const deck = typed("# 題\n\n<!-- col -->\n左\n\n<!-- col -->\n右", "2", "```\na\n---\nb\n```");
    const out = serializeMd(deck);
    expect(out).toContain("```\na\n---\nb\n```");
    expect(texts(parseMd(out).slides[1])).toEqual(texts(deck.slides[1]));
  });

  it("題名が `---` のときの書き方は変わらない", () => {
    const deck = typed("# 題\n\n元", "15", "---");
    expect(serializeMd(deck)).toContain("\n# ---\n");
    expect(texts(parseMd(serializeMd(deck)).slides[1])["15"]).toBe("---");
  });

  it("ノートの `---` は今までどおり `\\---`（#992）", () => {
    const deck = typed("# 題\n\n元", "1", "前\n---\n後");
    deck.slides[1].notes = textToParagraphs("n1\n---\nn2");
    const out = serializeMd(deck);
    expect(out).toContain("前\n>---\n後");
    expect(out).toContain("n1\n\\---\nn2");
    expect(paragraphsToText(parseMd(out).slides[1].notes!)).toBe("n1\n---\nn2");
  });

  it("区切りの `---` は区切りのまま、本文の `\\---` と `>---` の読み方も今までどおり", () => {
    expect(parseMd("# a\n\n---\n\n# b").slides).toHaveLength(2);
    expect(texts(parseMd("# a\n\nx\n\\---\ny").slides[0])["1"]).toBe("x\n\\---\ny");
    expect(texts(parseMd("# a\n\nx\n>---\ny").slides[0])["1"]).toBe("x\n---\ny");
  });

  it("samples の原稿の書き出しに `>---` は現れず、枚数も変わらない", () => {
    const files = [...readdirSync(resolve(root, "samples")).map((f) => `samples/${f}`), ...readdirSync(resolve(root, "samples/full")).map((f) => `samples/full/${f}`)]
      .filter((f) => f.endsWith(".md"));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const deck = parseMd(readFileSync(resolve(root, f), "utf8"));
      for (const t of [undefined, tpl]) {
        const out = serializeMd(deck, t);
        expect(out, f).not.toMatch(/^>---$/m);
        expect(parseMd(out).slides.length, f).toBe(deck.slides.length);
      }
    }
  });
});
