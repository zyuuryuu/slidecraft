/**
 * ai-bestofn-rejected-777.test.ts — #777（PR #771 の残所見 2 件）
 *
 * 1. AI パネルの Best-of-N で、拒否された候補（#764 の系統混在・#776 の形の崩れた ops 配列）は「差分なし＋
 *    warning 1 件」なので、旧採点 `(shouldRetry ? 100 : 0) + warnings.length` では 1 点になり、適用できる
 *    warning 2 件以上の候補より上に並んでいた。レビュー用プレビューに `rejected` を付け、採点で全文ドリフト
 *    （shouldRetry）より重く扱う。
 * 2. `chart-edit-ops.ts` の DATA op 名の手書きリスト（R8 違反）を `DataEditOpsSchema` から読む形に一本化した。
 */
import { describe, it, expect } from "vitest";
import { routeSlideEdit, reviewPreviewOf, scoreEditCandidate, type SlideEditPreview } from "../src/engine/slide-edit-route";
import { malformedDataOpsNotice, DataEditOpsSchema } from "../src/engine/chart-edit-ops";
import { parseMd } from "../src/engine/md-parser";

const old = parseMd("# 中身\n\n- 一\n- 二").slides[0];
const ctx = { index: 1, total: 3 };

describe("#777 所見 1: 拒否された候補は、適用できる候補より下に並ぶ", () => {
  it("系統混在の ops 配列のレビュー用プレビューには rejected が付く", () => {
    const raw = JSON.stringify([{ op: "setCell", row: 1, col: 1, text: "1" }, { op: "setField", idx: "1", text: "x" }]);
    const p = reviewPreviewOf(old, raw, routeSlideEdit(old, raw), ctx);
    expect(p?.rejected).toBe(true);
  });

  it("適用できる返答（Markdown）のプレビューには rejected が付かない", () => {
    const raw = "# 中身\n\n- 一\n- 二\n- 三";
    const p = reviewPreviewOf(old, raw, routeSlideEdit(old, raw), ctx);
    expect(p).not.toBeNull();
    expect(p?.rejected).toBeUndefined();
  });

  it("採点: 拒否（warning 1）は、warning 2 の適用できる候補・全文ドリフトより悪く、プレビューなしよりは良い", () => {
    const rejected: SlideEditPreview = { afterMd: "x", warnings: ["拒否"], rejected: true };
    const warned: SlideEditPreview = { afterMd: "y", warnings: ["a", "b"] };
    const drift: SlideEditPreview = { afterMd: "z", warnings: ["a", "b", "c"], shouldRetry: true };
    const clean: SlideEditPreview = { afterMd: "w", warnings: [] };
    expect(scoreEditCandidate(clean)).toBe(0);
    expect(scoreEditCandidate(warned)).toBe(2);
    expect(scoreEditCandidate(rejected)).toBeGreaterThan(scoreEditCandidate(warned));
    expect(scoreEditCandidate(rejected)).toBeGreaterThan(scoreEditCandidate(drift));
    expect(scoreEditCandidate(rejected)).toBeLessThan(scoreEditCandidate(null));
    expect(scoreEditCandidate(null)).toBe(Number.POSITIVE_INFINITY);
  });

  it("旧採点と同じ値のまま（拒否以外）: shouldRetry は +100、warning は 1 件 1 点", () => {
    expect(scoreEditCandidate({ afterMd: "", warnings: ["a"], shouldRetry: true })).toBe(101);
  });
});

describe("#777 所見 2: DATA op の名前はスキーマ 1 か所から読む（R8）", () => {
  it("スキーマにある DATA op はどれも、形が崩れていれば malformedDataOpsNotice が拾う", () => {
    const names = DataEditOpsSchema.element.options.map((o) => o.shape.op.value);
    expect(names.length).toBeGreaterThan(0);
    for (const op of names) expect(malformedDataOpsNotice(JSON.stringify([{ op }])), op).not.toBeNull();
  });

  it("DATA op でない名前だけの配列は拾わない", () => {
    expect(malformedDataOpsNotice(JSON.stringify([{ op: "setField" }]))).toBeNull();
  });
});
