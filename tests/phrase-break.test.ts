/** phrase-break.test.ts — 日本語の題名と短い本文を、語の途中や 1〜2 文字だけの行で折らない。 */
import { describe, it, expect } from "vitest";
import { breaksBadly, phraseLines, phrases, withLineBreaks } from "../src/engine/phrase-break";
import { estTextWidth } from "../src/engine/draw-target";
import type { Paragraph } from "../src/engine/slide-schema";

const TEXTS = [
  "窓口は業務改善チームに一本化", "画面と会計システムのやり取り", "現状の課題は転記・待ち時間・属人化の 3 つに絞られる", "2 年目から費用が下がる",
  "スマートフォンで承認する", "「差し戻し」の理由を（必ず）書く", "新制度の説明会を全国5か所で開く", "導入費用は120万円、効果は年間480万円です", "SlideCraft の使い方をチームに共有する",
];

describe("phrases", () => {
  it.each([["第2・第3倉庫で開始", ["第2・", "第3倉庫で"]], ["対象は約20社", ["約20社"]], ["全体の 6 割を占める", ["6 割を"]]] as const)("数の前後の 1 語と数を離さない: %s", (text, kept) => {
    for (const k of kept) expect(phrases(text).map((u) => u.trim()).some((u) => u.includes(k)), phrases(text).join("|")).toBe(true);
  });

  it("つなぐと元の文字列に戻る", () => {
    for (const t of [...TEXTS, "", " ", "English only text", "a"]) expect(phrases(t).join("")).toBe(t);
  });

  it.each([
    ["スマートフォンで承認する", "スマート"], ["384 時間を減らす", "384 "], ["全国5か所で開く", "全国5"], ["属人化を防ぐ", "属人"], ["新制度の説明会", "新"], ["入れるだけ", "入れ"],
    ["在庫の数え方が違う", "在庫の数え"], ["話し合い方を決める", "話し合い"], ["働き方改革を進める", "働き"],
  ])("「%s」の「%s」の後では折らない", (text, head) => {
    let at = 0;
    const cuts = phrases(text).map((u) => (at += u.length));
    expect(cuts).not.toContain(head.length);
  });
});

it("漢字とかなにまたがる動詞の途中では折らない", () => {
  const verbs = ["見込む", "見直す", "取り組む", "申し込む", "引き継ぐ", "立ち上げる", "切り替える", "振り分ける", "組み合わせる", "持ち込む", "話し合う", "読み込む"];
  for (const v of verbs) expect(phrases(`改善を${v}`), v).toEqual(["改善を", v]);
  expect(phrases("新しい取り組みを始める")[0]).toBe("新しい");
});

it("短い「〜の」と 1 文字の漢字を離さない", () => {
  expect(phrases("前の年より高い")[0]).toBe("前の年より");
  expect(phrases("申請の時に")[0]).toBe("申請の");
  expect(phrases("担当の方が確認する")[0]).toBe("担当の"); // 人を指す「方」
});

describe("phraseLines", () => {
  it("文節の切れ目だけで、枠の幅に収まる行に分ける", () => {
    expect(phraseLines("画面と会計システムのやり取り", 200, 22, 3, true)).toEqual(["画面と", "会計システムの", "やり取り"]);
    for (const t of TEXTS) for (const w of [160, 200, 300, 500]) {
      const lines = phraseLines(t, w, 22, 6, true);
      if (!lines) continue;
      expect(lines.join("")).toBe(t);
      for (const l of lines) expect(estTextWidth(l.trimEnd(), 22), l).toBeLessThanOrEqual(w);
      expect(breaksBadly(t, lines), lines.join("/")).toBe(false);
    }
  });

  it("いちばん少ない行数にする。渡した行数で収まらなければ undefined", () => {
    expect(phraseLines("やり取り", 200, 22, 3, true)).toEqual(["やり取り"]);
    expect(phraseLines("画面と会計システムのやり取り", 200, 22, 1, true)).toBeUndefined();
    // 補助の動詞の前（止まって／いる）は、ほかで折れないときだけ使う
    expect(phraseLines("今どこで止まっているかが分かる", 16 * 10.5, 16, 2, false)).toEqual(["今どこで止まって", "いるかが分かる"]);
    expect(phraseLines("今どこで止まっているかが分かる", 16 * 13, 16, 2, true)).toEqual(["今どこで", "止まっているかが分かる"]);
    expect(phraseLines("あ", 5, 22, 3, true)).toBeUndefined();
  });
});

describe("breaksBadly", () => {
  it("語の途中・最後の 1〜2 文字だけの行を見つける", () => {
    expect(breaksBadly("会計システムを見直す", ["会計システ", "ムを見直す"])).toBe(true);
    expect(breaksBadly("申請業務の見直し案", ["申請業務の見直し", "案"])).toBe(true);
    expect(breaksBadly("申請業務の見直し案", ["申請業務の", "見直し案"])).toBe(false);
    expect(breaksBadly("見直し案", ["見直し案"])).toBe(false);
  });
});

it("改行を入れても、太字の範囲と文字は変わらない", () => {
  const p: Paragraph = { bullet: true, segments: [{ text: "申請" }, { text: "業務の見", bold: true }, { text: "直し案" }] };
  const out = withLineBreaks(p, ["申請業務の", "見直し案"]);
  expect(out).toEqual({ bullet: true, segments: [{ text: "申請" }, { text: "業務の\n見", bold: true }, { text: "直し案" }] });
  expect(withLineBreaks(p, ["申請業務の見直し案"])).toEqual(p);
});

describe("形容詞と名詞の間（近い／棚）では、ほかで折れるなら折らない", () => {
  const lines = (text: string, chars: number, max = 3) => phraseLines(text, chars * 14, 14, max, false);
  it("同じ行数のまま、読点や助詞の後で折る", () => {
    const text = "受注のたびに歩くのをやめ、近い棚の注文をまとめて取る";
    for (const chars of [16, 17]) expect(lines(text, chars), `${chars} 字`).toEqual(["受注のたびに歩くのをやめ、", "近い棚の注文をまとめて取る"]);
    for (const chars of [18, 19, 20]) expect(lines(text, chars), `${chars} 字`).toEqual(["受注のたびに歩くのをやめ、近い棚の", "注文をまとめて取る"]);
    expect(lines("関東の倉庫を閉めて、新しい拠点を埼玉に置く", 15)).toEqual(["関東の倉庫を閉めて、", "新しい拠点を埼玉に置く"]);
    expect(lines("荷物の置き場を変え、大きな倉庫にまとめる", 14)).toEqual(["荷物の置き場を変え、", "大きな倉庫にまとめる"]);
  });
  it("ほかで折れなければ、行を増やさずそこで折る", () => {
    expect(lines("とても新しい配送拠点", 7, 2)).toEqual(["とても新しい", "配送拠点"]);
  });
  it("後ろの熟語の途中で折るよりは、形容詞の後を選ぶ", () => {
    expect(lines("表現の揺れに強い自然言語検索", 11.5, 2)).toEqual(["表現の揺れに強い", "自然言語検索"]);
  });
});
