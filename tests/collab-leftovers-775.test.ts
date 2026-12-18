/**
 * collab-leftovers-775.test.ts — #775（PR #773・#689 協働パネル 2 層化の残所見）のうち、挙動を固定するもの。
 *
 * 3. 協働中は「更新のお知らせ」の帯が協働の帯の裏に隠れる（帯は 1 本）。協働が終わったら、隠れていた帯が出る。
 * 5. host が一度も起動できなかった初回ユーザ（status=error のまま grants を読めていない）でも、
 *    「接続の設定」を開くかどうかを決められる（許可 0 として扱う）。PR #773 以前と同じく自動で開く。
 */
import { describe, it, expect } from "vitest";
import { noticeSlotPlan } from "../src/components/notice-slot-plan";
import { collabGrantsRead, collabSetupDecidable, collabEverConnected } from "../src/components/collab-panel-view";

describe("#775 所見 3: 協働中に隠れた更新の帯は、協働が終わると出る", () => {
  const base = { adjusting: false, intake: false, update: true };
  it("協働中は協働の帯が出て、更新の帯は隠れる（消えない）", () => {
    expect(noticeSlotPlan({ ...base, collab: true })).toEqual({ shown: "collab", hidden: ["update"] });
  });
  it("協働を停止すると、更新の帯が出る", () => {
    expect(noticeSlotPlan({ ...base, collab: false })).toEqual({ shown: "update", hidden: [] });
  });
});

describe("#775 所見 5: host が起動できなかった初回ユーザでも「接続の設定」の開閉を決められる", () => {
  it("許可を読み終えたら決められる（従来どおり）", () => {
    expect(collabGrantsRead({ status: "connected", grants: [] })).toBe(true);
    expect(collabGrantsRead({ status: "connecting", grants: undefined })).toBe(false);
  });
  it("status=error で許可が未読（undefined）なら、許可 0 として決める", () => {
    const grants = undefined;
    const grantsRead = collabGrantsRead({ status: "error", grants });
    expect(grantsRead).toBe(true);
    expect(collabSetupDecidable({ available: true, locked: false, grantsRead })).toBe(true);
    // 許可 0 = まだつないでいない → 開く側に決まる
    expect(collabEverConnected({ locked: false, grants })).toBe(false);
  });
});
