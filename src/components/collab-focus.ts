/**
 * collab-focus.ts — #847（ADR-0042 D3「選択の共有」）: GUI の選択をホストへ報告する形（report_focus の引数）。
 * 純粋関数だけ。送る側は useCollab（reportFocus）、いつ送るかは useCollabTabs（タブ・選択の変化を 300 ms でまとめる）。
 */

/** report_focus の indices: フォーカス中のスライドを先頭に、ほかの選択を昇順で（ホストは先頭を primaryIndex にする）。 */
export function focusIndices(activeSlide: number, selected: ReadonlySet<number>): number[] {
  return [activeSlide, ...[...selected].filter((i) => i !== activeSlide).sort((a, b) => a - b)];
}

/** 選択の変化をまとめる待ち時間（連続クリック・矢印キー送りで毎回送らない）。 */
export const FOCUS_REPORT_DEBOUNCE_MS = 300;
