/**
 * ai-hub-view.test.ts — ADR-0042 D2: ✨ AI パネル（1 枚・接続の状態で 3 つの顔）の見せ方の純粋な部分。
 */
import { describe, it, expect } from "vitest";
import { hubFace, groupChangeBatches, changeSummaryKey, cannedAsks, focusLine, memoBadges, type HubChange, type HubMemo } from "../src/components/ai-hub-view";

const ch = (over: Partial<HubChange>): HubChange => ({
  changeId: "c", batchId: "b", tool: "set_slide_markdown", kind: "edit", at: "2026-12-19T06:00:00.000Z",
  slides: [{ index: 1, title: "現状" }], status: "applied", canRevert: true, ...over,
});

describe("hubFace（どの顔を出すか）", () => {
  it("協働が使えない（ブラウザ版）→ unavailable", () => {
    expect(hubFace({ available: false, aiConnected: false, everAllowed: false, changes: [] })).toBe("unavailable");
  });
  it("一度も AI アプリを許可していない → connect（接続先を選ぶ）", () => {
    expect(hubFace({ available: true, aiConnected: false, everAllowed: false, changes: [] })).toBe("connect");
  });
  it("許可済み・または接続中で、AI の変更が無い → ready（頼み方を出す）", () => {
    expect(hubFace({ available: true, aiConnected: false, everAllowed: true, changes: [] })).toBe("ready");
    expect(hubFace({ available: true, aiConnected: true, everAllowed: false, changes: [] })).toBe("ready");
  });
  it("この資料に AI の変更がある → changes（変更の一覧）", () => {
    expect(hubFace({ available: true, aiConnected: true, everAllowed: true, changes: [ch({})] })).toBe("changes");
  });
});

describe("groupChangeBatches（AI の 1 回の作業ごとにまとめる）", () => {
  it("新しい作業が上。作業の中は起きた順。戻せる件数と、まとめて戻せるかを持つ", () => {
    const changes = [
      ch({ changeId: "1", batchId: "A", at: "2026-12-19T06:00:00.000Z" }),
      ch({ changeId: "2", batchId: "A", at: "2026-12-19T06:00:30.000Z", status: "reverted", canRevert: false }),
      ch({ changeId: "3", batchId: "B", at: "2026-12-19T06:10:00.000Z" }),
    ];
    const g = groupChangeBatches(changes);
    expect(g.map((b) => b.batchId)).toEqual(["B", "A"]);
    expect(g[1].changes.map((c) => c.changeId)).toEqual(["1", "2"]);
    expect(g[1]).toMatchObject({ applied: 1, canRevertAll: true, startedAt: "2026-12-19T06:00:00.000Z" });
  });
  it("作業の中に後から変えられたものがあれば、まとめて戻すことはできない（1 件ずつは可）", () => {
    const g = groupChangeBatches([ch({ changeId: "1", batchId: "A" }), ch({ changeId: "2", batchId: "A", status: "changed-later", canRevert: false })]);
    expect(g[0].canRevertAll).toBe(false);
  });
  it("全部戻し済みの作業は canRevertAll:false・applied:0", () => {
    const g = groupChangeBatches([ch({ status: "reverted", canRevert: false })]);
    expect(g[0]).toMatchObject({ applied: 0, canRevertAll: false });
  });
});

describe("changeSummaryKey（1 行の要約の文言キー）", () => {
  it("種類ごとに文言を分ける", () => {
    expect(changeSummaryKey(ch({ kind: "edit" }))).toBe("aiHub.change.edit");
    expect(changeSummaryKey(ch({ kind: "insert" }))).toBe("aiHub.change.insert");
    expect(changeSummaryKey(ch({ kind: "delete" }))).toBe("aiHub.change.delete");
    expect(changeSummaryKey(ch({ kind: "move" }))).toBe("aiHub.change.move");
    expect(changeSummaryKey(ch({ kind: "replace" }))).toBe("aiHub.change.replace");
  });
});

describe("cannedAsks（AI アプリへの依頼の例）", () => {
  it("MCP プロンプトと同じ 3 つ（名前が prompts.ts と一致）で、文言キーを持つ", () => {
    expect(cannedAsks().map((a) => a.prompt)).toEqual(["make_deck", "fix_selected_slides", "review_deck"]);
    for (const a of cannedAsks()) expect(a.key).toMatch(/^aiHub\.ask\./);
  });
});

describe("focusLine（AI アプリに伝わっている選択）", () => {
  it("共有中の資料なら、選んでいるスライドの番号（1 始まり）を返す", () => {
    expect(focusLine({ hostDocId: "d", activeSlide: 2, selected: new Set([2]) })).toEqual({ key: "aiHub.focus.one", num: 3 });
    expect(focusLine({ hostDocId: "d", activeSlide: 2, selected: new Set([0, 2, 4]) })).toEqual({ key: "aiHub.focus.many", num: 3, count: 3 });
  });
  it("AI と共有していない資料の選択は伝わらないので、何も言わない（共有していないことは「この資料と AI」の行が言う）", () => {
    expect(focusLine({ hostDocId: undefined, activeSlide: 0, selected: new Set([0]) })).toBeNull();
  });
});

describe("memoBadges（#862: サムネイルの印）", () => {
  const memo = (o: Partial<HubMemo>): HubMemo => ({ memoId: "m", slideIndex: 0, slideTitle: "", text: "t", status: "open", ...o });
  it("未完了のメモだけを、スライドごとに付けた順でまとめる。位置不明のメモはどのサムネイルにも付けない", () => {
    const b = memoBadges([
      memo({ slideIndex: 2, text: "a" }), memo({ slideIndex: 0, text: "b", status: "resolved" }),
      memo({ slideIndex: null, text: "c" }), memo({ slideIndex: 2, text: "d" }),
    ]);
    expect([...b]).toEqual([[2, ["a", "d"]]]);
  });
});
