/** #862: 書きかけのメモが、deck の変化（届くたびに参照は全部変わる）の後も同じスライドを指す。 */
import { describe, it, expect } from "vitest";
import { parseMd } from "../src/engine/md-parser";
import { trackSlide } from "../src/engine/slide-remap";

const deck = (...slides: string[]) => parseMd(slides.join("\n\n---\n\n"));
const A = "# 表紙", B = "# 現状\n\n- a", C = "# 課題\n\n- b";

describe("trackSlide", () => {
  const prev = deck(A, B, C);
  it("中身が同じ別の deck では動かない", () => expect(trackSlide(prev, deck(A, B, C), 1)).toBe(1));
  it("前に挿入されたら後ろへずれる", () => expect(trackSlide(prev, deck(A, "# 新", B, C), 1)).toBe(2));
  it("移動についていく", () => expect(trackSlide(prev, deck(B, A, C), 1)).toBe(0));
  it("後ろのスライドと入れ替わっても、タイトルが同じ隣を指さない", () => {
    const X = "# 同じ題\n\n- x", Y = "# 同じ題\n\n- y";
    expect(trackSlide(deck(A, X, Y), deck(A, Y, X), 1)).toBe(2);
    expect(trackSlide(deck(A, X, Y), deck(A, "# 新", X, Y), 1)).toBe(2);
  });
  it("その場で書き換わったら（タイトルが変わっても）位置を保つ", () => expect(trackSlide(prev, deck(A, "# 別の題\n\n- z", C), 1)).toBe(1));
  it("挿入と書き換えが同時なら、一意なタイトルで追う", () => expect(trackSlide(prev, deck(A, "# 新", "# 現状\n\n- a2", C), 1)).toBe(2));
  it("削除されたら null（隣のスライドを指さない）", () => expect(trackSlide(prev, deck(A, C), 1)).toBeNull());
});
