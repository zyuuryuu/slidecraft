/**
 * collab-focus-847.test.ts — #847: GUI → ホストの選択の報告（report_focus の引数）の形。
 */
import { describe, it, expect } from "vitest";
import { focusIndices } from "../src/components/collab-focus";

describe("#847 focusIndices", () => {
  it("フォーカス中のスライドが先頭、ほかの選択は昇順（重複なし）", () => {
    expect(focusIndices(3, new Set([5, 1, 3]))).toEqual([3, 1, 5]);
  });
  it("選択がフォーカスだけなら 1 つ", () => {
    expect(focusIndices(0, new Set([0]))).toEqual([0]);
  });
  it("選択にフォーカスが含まれていなくても先頭に入る（GUI の状態がずれても primaryIndex は見ているスライド）", () => {
    expect(focusIndices(2, new Set([4]))).toEqual([2, 4]);
  });
});
