/** #826: 「サンプルを見る」の原稿は 2 枚のスライドになり、見出し記号が本文に残らない。ボタン名は画面の表記と一致する。 */
import { describe, it, expect } from "vitest";
import { ONBOARDING_SAMPLE_MD } from "../src/components/onboarding-sample";
import { parseMd } from "../src/engine/md-parser";
import ja from "../src/i18n/locales/ja.json";

describe("#826 サンプル原稿", () => {
  it("2 枚に分かれ、本文に「# 」が文字のまま残らない", () => {
    const deck = parseMd(ONBOARDING_SAMPLE_MD);
    expect(deck.slides).toHaveLength(2);
    expect(JSON.stringify(deck)).not.toContain("# 次のステップ");
  });

  it("案内するボタン名は原稿入力の確定ボタンの表記", () => {
    expect(ONBOARDING_SAMPLE_MD).toContain(`「${ja.initModal.commit}」`);
  });
});
