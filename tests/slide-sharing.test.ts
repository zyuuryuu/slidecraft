/**
 * slide-sharing.test.ts — 中身が同じスライドは前の deck と同じ参照を使い回す（reshareSlides）。
 *
 * set_slide_markdown 等は deck 全体を zod で検証し、その出力（深い複製）を新しい deck にするため、書き換えていない
 * スライドまで参照が変わっていた。依頼メモ（#862）や AI の変更一覧（ADR-0042 D4）はスライドの参照で
 * 「同じスライド」を追うので、確定のたびに中身の同じスライドへ前の参照を戻す（中身は一切変えない）。
 */
import { describe, it, expect } from "vitest";
import { parseMd } from "../src/engine/md-parser";
import { DeckIRSchema } from "../src/engine/slide-schema";
import { duplicateSlideAt } from "../src/engine/deck-structure";
import { reshareSlides, sameContent } from "../src/engine/slide-sharing";

const md = "# 表紙\n\n---\n\n# 現状\n\n- a\n\n---\n\n# 課題\n\n- b";

describe("reshareSlides", () => {
  it("zod の検証で複製された deck でも、中身が同じスライドは前の参照に戻り、書き換えたスライドだけ新しい", () => {
    const prev = parseMd(md);
    const edited = parseMd("# 表紙\n\n---\n\n# 現状（改）\n\n- a\n\n---\n\n# 課題\n\n- b");
    const parsed = DeckIRSchema.parse({ ...prev, slides: [prev.slides[0], edited.slides[1], prev.slides[2]] });
    expect(parsed.slides[0]).not.toBe(prev.slides[0]); // 前提: zod は深く複製する
    const next = reshareSlides(prev, parsed);
    expect(next.slides[0]).toBe(prev.slides[0]);
    expect(next.slides[2]).toBe(prev.slides[2]);
    expect(next.slides[1]).toBe(parsed.slides[1]);
    expect(next).toEqual(parsed); // 中身は変えない
  });

  it("並べ替え・挿入を含む置き換えでも、同じ中身のスライドを見つけて使い回す（位置の情報 sourceLine* まで同じものだけ）", () => {
    const prev = parseMd(md);
    const fresh = parseMd("# 新").slides[0];
    const next = reshareSlides(prev, { ...prev, slides: [structuredClone(prev.slides[2]), fresh, structuredClone(prev.slides[0])] });
    expect(next.slides[0]).toBe(prev.slides[2]);
    expect(next.slides[2]).toBe(prev.slides[0]);
  });

  it("複製したスライドは元と同じ中身でも別の参照のまま（1 つの参照を 2 枚に使わない）", () => {
    const prev = parseMd(md);
    const { deck: dup } = duplicateSlideAt(prev, 1, "after");
    const next = reshareSlides(prev, dup);
    expect(next.slides[1]).toBe(prev.slides[1]);
    expect(next.slides[2]).not.toBe(prev.slides[1]);
    const twice = reshareSlides(prev, DeckIRSchema.parse(dup)); // 両方とも複製された場合も 1 枚だけ戻す
    expect(new Set(twice.slides).size).toBe(twice.slides.length);
  });

  it("何も使い回せないときと、すでに全部同じ参照のときは、渡された deck をそのまま返す", () => {
    const prev = parseMd(md);
    const other = parseMd("# 別\n\n---\n\n# 話");
    expect(reshareSlides(prev, other)).toBe(other);
    const same = { ...prev, slides: [...prev.slides] };
    expect(reshareSlides(prev, same)).toBe(same);
    expect(reshareSlides(null, other)).toBe(other);
  });
});

describe("sameContent", () => {
  it("キーの順序と undefined のキーの有無は区別しない。値の違いは区別する", () => {
    expect(sameContent({ a: 1, b: [1, { c: 2 }] }, { b: [1, { c: 2 }], a: 1, d: undefined })).toBe(true);
    expect(sameContent({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameContent([1, 2], [2, 1])).toBe(false);
    expect(sameContent({ a: null }, { a: undefined })).toBe(false);
  });
});
