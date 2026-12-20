/**
 * host-memos-862.test.ts — #862（ADR-0042 D3「依頼メモ」）: スライドに付けた AI 宛てのメモが、構造の変更
 * （挿入・移動・削除・複製）や丸ごと置き換えの後も同じスライドを指し続けること（純粋な MemoStore の単体）。
 *
 * 位置の保ち方は案 A（Issue #862）: スライドに永続 id を振らず（DeckIR の型は変えない＝R4 不要）、
 * 変更の前後でスライドの参照（構造の操作は生き残ったスライドの参照を保つ）→ 変更位置 → タイトルの順で写す。
 */
import { describe, it, expect } from "vitest";
import { parseMd } from "../src/engine/md-parser";
import { insertSlideAt, deleteSlideAt, duplicateSlideAt, moveSlideTo } from "../src/engine/deck-structure";
import { slideTitle } from "../src/engine/md-serializer";
import { MemoStore } from "../src/mcp/host-memos";
import type { DeckIR } from "../src/engine/slide-schema";

const DOC = "doc-1";
const deck0 = (): DeckIR => parseMd("# 表紙\n\n---\n\n# 現状\n\n- a\n\n---\n\n# 課題\n\n- b\n\n---\n\n# まとめ\n\n- c");

function setup() {
  const store = new MemoStore();
  let deck = deck0();
  const memo = store.add(DOC, deck.slides, 2, "ここを図にしたい", 1000); // 「課題」に付ける
  const at = () => store.list(DOC)[0];
  const apply = (next: DeckIR, changed?: number[]) => {
    deck = next;
    store.sync(DOC, deck.slides, changed);
  };
  return { store, memo, at, apply, deck: () => deck };
}

describe("#862 依頼メモ: 構造の変更の後も同じスライドを指す", () => {
  it("付けたメモは index・そのスライドのタイトル・本文・open を返す", () => {
    const { memo, at } = setup();
    expect(memo).toMatchObject({ docId: DOC, slideIndex: 2, slideTitle: "課題", text: "ここを図にしたい", status: "open" });
    expect(typeof memo.memoId).toBe("string");
    expect(at()).toEqual(memo);
  });

  it("前に 1 枚挿入すると、メモは 1 つ後ろへずれて同じ「課題」を指す", () => {
    const { at, apply, deck } = setup();
    const { deck: next, at: ins } = insertSlideAt(deck(), 0, parseMd("# 新しい章").slides[0], "after");
    apply(next, [ins]);
    expect(at().slideIndex).toBe(3);
    expect(slideTitle(deck().slides[3])).toBe("課題");
    expect(at().slideTitle).toBe("課題");
  });

  it("移動すると、メモは移動先の位置を指す（メモの付いたスライド自身の移動も、他の移動も）", () => {
    const { at, apply, deck } = setup();
    apply(moveSlideTo(deck(), 2, 0), [0]); // 課題 → 先頭
    expect(at().slideIndex).toBe(0);
    apply(moveSlideTo(deck(), 3, 0), [0]); // まとめ → 先頭（課題は 1 へ）
    expect(at().slideIndex).toBe(1);
    expect(slideTitle(deck().slides[1])).toBe("課題");
  });

  it("前の 1 枚を削除すると 1 つ前へ。メモの付いたスライド自身を削除すると位置不明（元のタイトル付き）", () => {
    const { at, apply, deck } = setup();
    apply(deleteSlideAt(deck(), 1) as DeckIR, []); // 現状を削除
    expect(at().slideIndex).toBe(1);
    apply(deleteSlideAt(deck(), 1) as DeckIR, []); // 課題そのものを削除
    expect(at()).toMatchObject({ slideIndex: null, slideTitle: "課題" });
  });

  it("削除で消えたスライドと同じタイトルの別スライドが残っていても、そちらへ付け替えない", () => {
    const { store, apply, deck } = setup();
    const { deck: withDup } = duplicateSlideAt(deck(), 2, "after"); // 課題, 課題（複製）
    apply(withDup, [3]);
    expect(store.list(DOC)[0].slideIndex).toBe(2);
    apply(deleteSlideAt(deck(), 2) as DeckIR, []); // 元の課題を削除（複製は 2 へ詰まる）
    expect(store.list(DOC)[0].slideIndex).toBeNull();
  });

  it("前に複製すると（position before）、メモは元のスライドに残る（複製の側へ移らない）", () => {
    const { at, apply, deck } = setup();
    const { deck: next, newIndex } = duplicateSlideAt(deck(), 2, "before");
    apply(next, [newIndex]);
    expect(newIndex).toBe(2);
    expect(at().slideIndex).toBe(3);
  });

  it("そのスライドの中身の書き換え（同じ枚数・変更位置が既知）では位置を保ち、タイトルを新しいものに更新する", () => {
    const { at, apply, deck } = setup();
    const slides = [...deck().slides];
    slides[2] = parseMd("# 課題（改）\n\n- b2").slides[0];
    apply({ ...deck(), slides }, [2]);
    expect(at()).toMatchObject({ slideIndex: 2, slideTitle: "課題（改）" });
  });

  it("丸ごと置き換え（変更位置が不明）ではタイトルの一致で写す。合わなければ位置不明と元のタイトル", () => {
    const { at, apply } = setup();
    apply(parseMd("# 表紙\n\n---\n\n# 課題\n\n- b\n\n---\n\n# 現状\n\n- a"), undefined);
    expect(at()).toMatchObject({ slideIndex: 1, slideTitle: "課題" });
    apply(parseMd("# 表紙\n\n---\n\n# 別の話\n\n- x"), undefined);
    expect(at()).toMatchObject({ slideIndex: null, slideTitle: "課題" });
  });

  it("丸ごと置き換えで同じタイトルが複数あるときは、同じ位置が合えばそこ、決められなければ位置不明（推測で付け替えない）", () => {
    const { at, apply } = setup();
    apply(parseMd("# 表紙\n\n---\n\n# 現状\n\n---\n\n# 課題\n\n---\n\n# 課題"), undefined);
    expect(at().slideIndex).toBe(2);
    apply(parseMd("# 課題\n\n---\n\n# 表紙\n\n---\n\n# 現状\n\n---\n\n# 課題"), undefined);
    expect(at().slideIndex).toBeNull();
  });

  it("位置不明になったメモは、その後の変更で勝手に戻らない（元のタイトルの別スライドが現れても）", () => {
    const { at, apply, deck } = setup();
    apply(deleteSlideAt(deck(), 2) as DeckIR, []);
    expect(at().slideIndex).toBeNull();
    apply(parseMd("# 表紙\n\n---\n\n# 課題"), undefined);
    expect(at()).toMatchObject({ slideIndex: null, slideTitle: "課題" });
  });
});

describe("#862 依頼メモ: 完了・削除・文書ごとの一覧", () => {
  it("resolve は status と完了メモだけを変え、本文は変えない。二度目は already-resolved", () => {
    const { store, memo } = setup();
    const r = store.resolve(memo.memoId, "図に置き換えた", 2000);
    expect(r).toMatchObject({ ok: true, memo: { status: "resolved", resolution: "図に置き換えた", text: "ここを図にしたい" } });
    expect(store.resolve(memo.memoId, undefined, 3000)).toMatchObject({ ok: false, reason: "already-resolved" });
    expect(store.resolve("nope", undefined, 3000)).toMatchObject({ ok: false, reason: "memo-not-found" });
  });

  it("remove で消える。文書ごとに分かれ、dropDoc でその文書のメモだけ消える", () => {
    const { store, memo } = setup();
    const other = store.add("doc-2", deck0().slides, 0, "表紙の写真を差し替え", 1500);
    expect(store.list().map((m) => m.memoId).sort()).toEqual([memo.memoId, other.memoId].sort());
    expect(store.list("doc-2")).toEqual([other]);
    store.dropDoc("doc-2");
    expect(store.list("doc-2")).toEqual([]);
    expect(store.remove(memo.memoId)).toBe(true);
    expect(store.remove(memo.memoId)).toBe(false);
    expect(store.list()).toEqual([]);
  });

  it("範囲外の index・空の本文は付けない（never-silent に throw）", () => {
    const store = new MemoStore();
    expect(() => store.add(DOC, deck0().slides, 4, "x", 0)).toThrow(/範囲外/);
    expect(() => store.add(DOC, deck0().slides, 0, "   ", 0)).toThrow(/空/);
  });
});
