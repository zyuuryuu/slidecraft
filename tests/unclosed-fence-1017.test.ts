/**
 * unclosed-fence-1017.test.ts — #1017: 本文の欄に閉じていない ``` を打つと、書き出して読み直したときに
 * 後ろの `---` が全部 ``` の中と読まれ、後ろのスライドがまるごと 1 枚に取り込まれていた。#998 の `>---` と
 * 同じ形で `>``` ` と書く（読み込みはもともとこの行を本文の ``` と読む）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd, type SerializeTemplate } from "../src/engine/md-serializer";
import { textToParagraphs, paragraphsToText } from "../src/engine/field-text";
import { loadTemplate } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import type { DeckIR, SlideIR } from "../src/engine/slide-schema";

const loaded = await loadTemplate(readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")));
const tpl: SerializeTemplate = { catalog: buildCatalog(loaded), layouts: loaded.layouts };

function typed(md: string, idx: string, text: string): DeckIR {
  const deck = parseMd(`# 最初\n\n本文\n\n---\n\n${md}\n\n---\n\n# 後ろ1\n\n本文\n\n---\n\n# 後ろ2\n\n本文`);
  expect(deck.slides).toHaveLength(4);
  const s = deck.slides[1];
  s.placeholders = [...s.placeholders.filter((p) => p.idx !== idx), { idx, paragraphs: textToParagraphs(text) }]
    .sort((a, b) => Number(a.idx) - Number(b.idx));
  return deck;
}
const texts = (s: SlideIR) => Object.fromEntries(s.placeholders.map((p) => [p.idx, paragraphsToText(p.paragraphs)]));

const COLS = "# 題\n\n<!-- col -->\n左\n\n<!-- col -->\n右";
const DIAGRAM = "# 題\n\n元\n\n```diagram\nnodes:\n  - id: a\n    label: A\n```";
const CASES: [string, string, string, string][] = [
  ["本文", "# 題\n\n元", "1", "x\n```\ny"],
  ["本文の先頭・言語つき", "# 題\n\n元", "1", "```js\ny"],
  ["1 行に ```x```", "# 題\n\n元", "1", "a\n```x```\nb"],
  ["あとに `---`", "# 題\n\n元", "1", "x\n```\n---\ny"],
  ["2 列の左", COLS, "1", "x\n```\ny"],
  ["2 列の右", COLS, "2", "x\n```"],
  ["列で、閉じた組のあとにもう 1 つ", COLS, "2", "```\na\n---\n```\nb\n```\nc"],
  ["カード", "# 題\n\n<!-- card -->\n### A\n左\n\n<!-- card -->\n### B\n右", "1", "### A\n```\n後"],
  ["図のある本文（図の ``` と組にしない）", DIAGRAM, "1", "x\n```\ny"],
  ["表のある本文", "# 題\n\n元\n\n| a | b |\n| --- | --- |\n| 1 | 2 |", "1", "x\n```\ny"],
];

describe.each([["テンプレ無し", undefined], ["テンプレあり", tpl]] as const)("#1017 — 閉じていない ``` を打っても取り込まない（%s）", (_n, t) => {
  it.each(CASES)("%s", (_c, md, idx, text) => {
    const deck = typed(md, idx, text);
    const out = serializeMd(deck, t);
    const back = parseMd(out);
    expect(back.slides.map(texts)).toEqual(deck.slides.map(texts));
    expect(back.slides[1].diagram).toEqual(deck.slides[1].diagram);
    expect(back.slides[1].table).toEqual(deck.slides[1].table);
    expect(back.slides[1].code).toBeUndefined();
    expect(serializeMd(back, t)).toBe(out);
  });

  it("ノートがあっても、ノートはノートのまま", () => {
    const deck = typed("# 題\n\n元", "1", "x\n```\ny");
    deck.slides[1].notes = textToParagraphs("n1\n```\nn2");
    const back = parseMd(serializeMd(deck, t));
    expect(back.slides.map(texts)).toEqual(deck.slides.map(texts));
    expect(paragraphsToText(back.slides[1].notes!)).toBe("n1\n```\nn2");
  });
});

describe("#1017 — 変えないもの", () => {
  it("閉じた ``` はそのまま書く", () => {
    const deck = typed(COLS, "2", "```\na\n```");
    expect(serializeMd(deck)).toContain("\n```\na\n```\n");
    expect(serializeMd(deck)).not.toContain(">```");
  });
  it("題名が ``` のときの書き方は変わらない", () => {
    expect(serializeMd(typed("# 題\n\n元", "15", "```"))).toContain("\n# ```\n");
  });
  it("コードの図はそのまま", () => {
    const md = "# 題\n\n```python\na\n---\nb\n```\n";
    expect(serializeMd(parseMd(md))).toBe(md);
  });
});
