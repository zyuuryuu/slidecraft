/** ui-wording.test.ts — 画面の文言に口語が戻らないようにする（docs/design/ui-wording.md）。 */
import { describe, it, expect } from "vitest";
import ja from "../src/i18n/locales/ja.json";
import en from "../src/i18n/locales/en.json";

/** 避ける語 → 代わりの語。 */
const AVOID: [RegExp, string][] = [
  [/(?<!不)足[すしせさ]/, "追加"],
  [/(?<![りきし見])直[すしせさ]/, "編集・修正"], // やり直す・開き直す・配置し直す・見直す は別の語
  [/(?<!取り)消[すしせさ]/, "削除"],
  [/選[ぶびべん]/, "選択"],
  [/作[るりれらっ]/, "作成"],
  [/使[ういえわっ]/, "使用"],
  [/つな[ぐぎがげい]/, "接続"],
  [/終え/, "終了"],
  [/貼[るっれ]/, "貼り付け"],
  [/見せ/, "表示"],
  [/頼[むんみ]/, "依頼"],
  [/ふつう|もっと|くらい|ちょっと/, "標準・より・程度"],
  [/マス(?!タ)/, "セル"],
  [/札/, "ラベル"],
  [/デッキ/, "資料"],
];

/** AI に送る文は対象外（言い方で AI の動きが変わる）。slideForm.body.add は、箇条書きの欄を 1 つにする変更で無くなる。 */
const SKIP = [/^reviewBar\.prompt/, /^collab\.shareText$/, /^slideForm\.body\.add\./];

function* texts(node: object, path = ""): Generator<[string, string]> {
  for (const [key, value] of Object.entries(node)) {
    if (typeof value === "string") yield [path + key, value];
    else yield* texts(value as object, `${path}${key}.`);
  }
}

describe("画面の文言", () => {
  it("口語を使わない", () => {
    const found = [...texts(ja)]
      .filter(([key]) => !SKIP.some((s) => s.test(key)))
      .flatMap(([key, text]) => AVOID.filter(([word]) => word.test(text)).map(([, instead]) => `${key}: ${text} → ${instead}`));
    expect(found).toEqual([]);
  });

  it("AI アプリの設定への追加は、書いた事実を言う（ja / en）", () => {
    expect(ja.connectTargets.how.registered).toBe("{{app}} の設定に SlideCraft を追加しました");
    expect(en.connectTargets.how.registered).toMatch(/^Added SlideCraft to .*settings$/);
    for (const d of [ja, en]) expect([...texts(d.connectTargets)].map(([, text]) => text).join("\n")).not.toMatch(/登録|\bregister/i);
  });
});
