/**
 * host-changes-d4.test.ts — ADR-0042 D4「AI の変更は一覧で見えて、1 件ずつ戻せる」の純粋な部分（ChangeLog）。
 *
 * 設計（docs/design/ai-change-list.md）: 確定のたびに変更前後の deck を覚え、スライドの参照で「同じスライド」を追う
 * （構造の操作と reshareSlides が、変えていないスライドの参照を保つ）。1 件だけ戻すときは、今の deck の上で
 * そのスライドだけを変更前に戻す。そのスライドが後から変えられていれば、黙って上書きせず changed-later で断る。
 */
import { describe, it, expect } from "vitest";
import { parseMd } from "../src/engine/md-parser";
import { insertSlideAt, deleteSlideAt, duplicateSlideAt, moveSlideTo } from "../src/engine/deck-structure";
import { slideTitle } from "../src/engine/md-serializer";
import { ChangeLog } from "../src/mcp/host-changes";
import type { DeckIR } from "../src/engine/slide-schema";

const DOC = "doc-1";
const base = (): DeckIR => parseMd("# 表紙\n\n---\n\n# 現状\n\n- a\n\n---\n\n# 課題\n\n- b\n\n---\n\n# まとめ\n\n- c");
const titles = (d: DeckIR) => d.slides.map((s) => slideTitle(s));
/** index i の 1 枚だけを書き換えた deck（他のスライドは同じ参照）。 */
function editAt(d: DeckIR, i: number, md: string): DeckIR {
  const slides = [...d.slides];
  slides[i] = parseMd(md).slides[0];
  return { ...d, slides };
}

describe("ChangeLog: 記録と一覧", () => {
  it("AI の変更だけを一覧に出し、どのスライドを・何で変えたかを今の位置で返す（GUI の変更は出さない）", () => {
    const log = new ChangeLog();
    const d0 = base();
    const d1 = editAt(d0, 2, "# 課題（改）\n\n- b2");
    log.record(DOC, "ai", "set_slide_markdown", d0, d1, [2], 1000);
    const d2 = editAt(d1, 0, "# 表紙（人）");
    log.record(DOC, "gui", "set_slide_markdown", d1, d2, [0], 2000);
    const list = log.list(DOC, d2);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ tool: "set_slide_markdown", kind: "edit", status: "applied", canRevert: true, slides: [{ index: 2, title: "課題（改）" }] });
  });

  it("続けて行った AI の変更は 1 まとまり（同じ batchId）。人の変更か 2 分の間があくと次のまとまり", () => {
    const log = new ChangeLog();
    let d = base();
    const step = (origin: "ai" | "gui", i: number, md: string, at: number) => {
      const next = editAt(d, i, md);
      log.record(DOC, origin, "set_slide_markdown", d, next, [i], at);
      d = next;
    };
    step("ai", 1, "# A", 0);
    step("ai", 2, "# B", 30_000);
    step("gui", 3, "# 人", 40_000);
    step("ai", 1, "# C", 50_000);
    step("ai", 2, "# D", 50_000 + 121_000);
    const b = log.list(DOC, d).map((c) => c.batchId);
    expect(b[0]).toBe(b[1]);
    expect(b[2]).not.toBe(b[1]);
    expect(b[3]).not.toBe(b[2]);
  });

  it("新しい順ではなく起きた順で返す。文書ごとに分かれ、dropDoc で消える", () => {
    const log = new ChangeLog();
    const d0 = base();
    const d1 = editAt(d0, 1, "# 1");
    const d2 = editAt(d1, 2, "# 2");
    log.record(DOC, "ai", "set_slide_markdown", d0, d1, [1], 1);
    log.record(DOC, "ai", "set_slide_markdown", d1, d2, [2], 2);
    log.record("doc-2", "ai", "set_slide_markdown", d0, d1, [1], 3);
    expect(log.list(DOC, d2).map((c) => c.slides[0].title)).toEqual(["1", "2"]);
    log.dropDoc("doc-2");
    expect(log.list("doc-2", d1)).toEqual([]);
  });
});

describe("ChangeLog: 1 件ずつ戻す", () => {
  it("書き換えを戻すと、そのスライドだけが変更前に戻り、後から行った別のスライドの変更は残る", () => {
    const log = new ChangeLog();
    const d0 = base();
    const d1 = editAt(d0, 1, "# 現状（AI）");
    const c1 = log.record(DOC, "ai", "set_slide_markdown", d0, d1, [1], 1);
    const d2 = editAt(d1, 2, "# 課題（AI）");
    log.record(DOC, "ai", "set_slide_markdown", d1, d2, [2], 2);
    const r = log.revert(c1.changeId, d2);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(titles(r.deck)).toEqual(["表紙", "現状", "課題（AI）", "まとめ"]);
    expect(r.deck.slides[1]).toBe(d0.slides[1]); // 変更前のスライドそのもの（図や配置も変更前のまま）
    expect(log.list(DOC, r.deck).map((c) => c.status)).toEqual(["reverted", "applied"]);
    expect(log.list(DOC, r.deck)[0].slides).toEqual([{ index: 1, title: "現状" }]); // 戻した後は今あるスライド（変更前）を指す
  });

  it("そのスライドが後から変えられていれば、上書きせず changed-later で断る", () => {
    const log = new ChangeLog();
    const d0 = base();
    const d1 = editAt(d0, 1, "# 現状（AI）");
    const c1 = log.record(DOC, "ai", "set_slide_markdown", d0, d1, [1], 1);
    const d2 = editAt(d1, 1, "# 現状（人が直した）");
    log.record(DOC, "gui", "set_slide_markdown", d1, d2, [1], 2);
    expect(log.revert(c1.changeId, d2)).toMatchObject({ ok: false, reason: "changed-later" });
    expect(log.list(DOC, d2)[0]).toMatchObject({ status: "changed-later", canRevert: false });
  });

  it("挿入・複製を戻すとその 1 枚が消え、削除を戻すと元の隣の後ろに戻り、移動を戻すと元の隣に戻る", () => {
    const log = new ChangeLog();
    const d0 = base();
    const ins = insertSlideAt(d0, 0, parseMd("# 新しい章").slides[0], "after"); // 1 に挿入
    const cIns = log.record(DOC, "ai", "insert_slide", d0, ins.deck, [ins.at], 1);
    const dup = duplicateSlideAt(ins.deck, 3, "after"); // 課題を複製 → 4
    const cDup = log.record(DOC, "ai", "duplicate_slide", ins.deck, dup.deck, [dup.newIndex], 2);
    const del = deleteSlideAt(dup.deck, 2) as DeckIR; // 現状を削除
    const cDel = log.record(DOC, "ai", "delete_slide", dup.deck, del, [], 3);
    const mov = moveSlideTo(del, 4, 0); // まとめ → 先頭
    const cMov = log.record(DOC, "ai", "move_slide", del, mov, [0], 4);
    expect(titles(mov)).toEqual(["まとめ", "表紙", "新しい章", "課題", "課題"]);

    let d = mov;
    const back = (id: string) => {
      const r = log.revert(id, d);
      if (!r.ok) throw new Error(r.reason);
      d = r.deck;
    };
    back(cIns.changeId);
    expect(titles(d)).toEqual(["まとめ", "表紙", "課題", "課題"]);
    back(cDel.changeId); // 現状は元の前の隣（表紙… は位置 0 だった新しい章が消えたので、元の前の隣＝新しい章 → 無い → 表紙の後ろ）
    expect(titles(d)).toEqual(["まとめ", "表紙", "現状", "課題", "課題"]);
    back(cMov.changeId);
    expect(titles(d)).toEqual(["表紙", "現状", "課題", "課題", "まとめ"]);
    back(cDup.changeId);
    expect(titles(d)).toEqual(["表紙", "現状", "課題", "まとめ"]);
    expect(d.slides).toEqual(d0.slides);
  });

  it("丸ごと置き換えは、その後に何も変わっていないときだけ戻せる", () => {
    const log = new ChangeLog();
    const d0 = base();
    const d1 = parseMd("# 全部書き直し\n\n---\n\n# 2 枚目");
    const c = log.record(DOC, "ai", "set_deck_markdown", d0, d1, undefined, 1);
    expect(log.list(DOC, d1)[0]).toMatchObject({ kind: "replace", canRevert: true });
    const d2 = editAt(d1, 1, "# 人が直した");
    expect(log.revert(c.changeId, d2)).toMatchObject({ ok: false, reason: "changed-later" });
    const r = log.revert(c.changeId, d1);
    expect(r.ok && r.deck).toBe(d0);
  });

  it("まとまりを戻すと新しい順に全部戻す。どれか 1 つでも戻せなければ何も変えない", () => {
    const log = new ChangeLog();
    const d0 = base();
    const d1 = editAt(d0, 1, "# A");
    const c1 = log.record(DOC, "ai", "set_slide_markdown", d0, d1, [1], 1);
    const ins = insertSlideAt(d1, 1, parseMd("# B").slides[0], "after");
    log.record(DOC, "ai", "insert_slide", d1, ins.deck, [ins.at], 2);
    const r = log.revertBatch(c1.batchId, ins.deck);
    expect(r.ok && titles(r.deck)).toEqual(titles(d0));

    const human = editAt(ins.deck, 1, "# 人");
    expect(log.revertBatch(c1.batchId, human)).toMatchObject({ ok: false, reason: "changed-later" });
  });

  it("戻した変更をもう一度戻そうとすると already-reverted、知らない id は change-not-found", () => {
    const log = new ChangeLog();
    const d0 = base();
    const d1 = editAt(d0, 1, "# A");
    const c = log.record(DOC, "ai", "set_slide_markdown", d0, d1, [1], 1);
    const r = log.revert(c.changeId, d1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(log.revert(c.changeId, r.deck)).toMatchObject({ ok: false, reason: "already-reverted" });
    expect(log.revert("nope", d1)).toMatchObject({ ok: false, reason: "change-not-found" });
  });
});
