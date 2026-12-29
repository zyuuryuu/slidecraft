/**
 * typed-lines.test.ts — フォームの本文に、手で自然に書いた文字や貼り付けた文字の読み取り。
 *  1. 読めるもの 2. 読み違えないもの 3. 今までの記法は同じに読む 4. 字下げ 5. 表の貼り付け
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join, resolve } from "path";
import { parseMd } from "../src/engine/md-parser";
import { paragraphsToText, textToParagraphs } from "../src/engine/field-text";
import { pastedTable, readTypedLines, shiftTypedIndent } from "../src/engine/typed-lines";

const read = (typed: string) => paragraphsToText(textToParagraphs(readTypedLines(typed)));

describe("読めるもの", () => {
  it.each<[string, string, string]>([
    ["・", "・売上\n・ 利益\n･費用", "- 売上\n- 利益\n- 費用"],
    ["・で始まる数字", "・5%増\n・3件", "- 5%増\n- 3件"],
    ["●", "●人材を育てる\n● 仕組みを作る", "- 人材を育てる\n- 仕組みを作る"],
    ["●のあとが年・部などの語", "●年間計画\n●社内の目標", "- 年間計画\n- 社内の目標"],
    ["○が並ぶ", "○安い\n○早い", "- 安い\n- 早い"],
    ["- の後ろに空白が無い", "-売上\n－利益", "- 売上\n- 利益"],
    ["全角の番号", "１．集める\n２．選ぶ", "1. 集める\n2. 選ぶ"],
    ["空白の無い番号", "1.集める\n2.選ぶ", "1. 集める\n2. 選ぶ"],
    ["かっこ", "1)集める\n2)選ぶ", "1. 集める\n2. 選ぶ"],
    ["両かっこ", "（1）集める\n（2）選ぶ", "1. 集める\n2. 選ぶ"],
    ["読点", "1、集める\n2、選ぶ", "1. 集める\n2. 選ぶ"],
    ["丸数字", "①集める\n② 選ぶ\n③配る", "1. 集める\n2. 選ぶ\n3. 配る"],
    ["全角の空白の字下げ", "・売上\n　・国内\n　　・東日本", "- 売上\n  - 国内\n    - 東日本"],
    ["タブの字下げ", "・売上\n\t・国内", "- 売上\n  - 国内"],
    ["全角の空白と -", "- 売上\n　- 国内", "- 売上\n  - 国内"],
    ["番号の下の、字下げの無い箇条書き", "1.集める\n・名簿\n2.選ぶ\n・基準", "1. 集める\n  - 名簿\n2. 選ぶ\n  - 基準"],
    ["番号の下の字下げ", "①集める\n　・名簿\n②選ぶ", "1. 集める\n  - 名簿\n2. 選ぶ"],
    ["空行をはさむ番号", "①集める\n\n②選ぶ", "1. 集める\n\n2. 選ぶ"],
    ["見出し", "## 目的\n早くする", "### 目的\n早くする"],
    ["■の見出し", "■目的\n早くする\n\n■方法\n・自動化", "### 目的\n早くする\n\n### 方法\n- 自動化"],
    ["■が並ぶだけなら箇条書き", "■目的\n■方法", "- 目的\n- 方法"],
    ["名前：内容", "・田中：日程案\n・佐藤：一覧", "- 田中：日程案\n- 佐藤：一覧"],
    ["Word の箇条書き", "•\t売上\n•\t利益", "- 売上\n- 利益"],
    ["Word の記号フォント", "\uf0b7\t売上\nl\t利益\no\t費用", "- 売上\n- 利益\n- 費用"],
    ["Word の番号", "1.\t集める\n2.\t選ぶ", "1. 集める\n2. 選ぶ"],
    ["行内の改行", "売上\v利益", "売上\n利益"],
  ])("%s", (_, typed, expected) => expect(read(typed)).toBe(expected));
});

describe("読み違えないもの（書いた文字のまま）", () => {
  it.each([
    "売上 - 費用", "-5%の減少", "- ", "-", "-続く-", "1.5倍に増えた", "１．５倍", "3.5億円", "2026.1.5 会議", "2026年1月5日", "1/5 会議", "10:30 開始", "9/15：中間レビュー",
    "注：速報値", "※ 速報値", "①と②を比べる", "①の案を採る", "●月●日に実施", "●月末に開始", "●社と契約", "●%の増加", "○○株式会社", "○ 対応済み\n× 未対応", "○ 対応済み", "・・・", "・",
    "③配る", "3）配る", "(2026) 年度", "— 山田太郎", "■目的", "#1 の施策", "　字下げした段落", "→ 次へ", "3、4日かかる", "l", "n 数",
    "①集める\n説明の文\n②選ぶ", "売上\t120\n利益\t40",
  ])("%j", (typed) => expect(readTypedLines(typed)).toBe(typed));
  it("``` の中は触らない", () => expect(readTypedLines("```\n・a\n①b\n②c\n```\n・d")).toBe("```\n・a\n①b\n②c\n```\n- d"));
});

describe("今までの記法", () => {
  it("番号の後の別の箇条書き・字下げ・3 から始まる番号は、同じに読む", () => {
    for (const t of ["1. a\n2. b\n- c", "1. a\n- b\n1. c", "1. a\n  - x\n2. b\n- c", "- a\n    - b\n      - c", "3. a", "1. a\n文\n1. b", "* a\n* b", "1) a\n2) b", "### 見出し\n- a", "**太字**：a"]) {
      expect(read(t), t).toBe(paragraphsToText(textToParagraphs(t)));
    }
  });
  it("samples/ の全本文が、今までと同じに読める", () => {
    const dir = resolve(__dirname, "../samples");
    let n = 0;
    for (const f of readdirSync(dir, { recursive: true }) as string[]) {
      if (!f.endsWith(".md")) continue;
      for (const s of parseMd(readFileSync(join(dir, f), "utf8")).slides) for (const p of s.placeholders) {
        const text = paragraphsToText(p.paragraphs);
        expect(read(text), `${f}: ${text}`).toBe(paragraphsToText(textToParagraphs(text)));
        n++;
      }
    }
    expect(n).toBeGreaterThan(100);
  });
});

describe("Tab の字下げ", () => {
  it("・ や番号の行を 1 段ずつ動かす。文の行では何もしない", () => {
    const t = "・売上\n・国内";
    const deeper = shiftTypedIndent(t, 5, 5, false)!;
    expect(deeper).toEqual({ text: "・売上\n  ・国内", selectionStart: 7, selectionEnd: 7 });
    expect(shiftTypedIndent(deeper.text, 7, 7, true)).toEqual({ text: t, selectionStart: 5, selectionEnd: 5 });
    expect(shiftTypedIndent("・売上\n　・国内", 6, 6, true)!.text).toBe(t);
    expect(shiftTypedIndent("売上の話", 2, 2, false)).toBeNull();
  });
});

describe("表の貼り付け", () => {
  it("Excel のマスを行と列にする", () => {
    expect(pastedTable("月\t売上\r\n4月\t120\r\n5月\t140\r\n")).toEqual([["月", "売上"], ["4月", "120"], ["5月", "140"]]);
    expect(pastedTable("\t4月\n売上\t120")).toEqual([["", "4月"], ["売上", "120"]]);
    expect(pastedTable('項目\t"1行目\n2行目"\n"5"" 画面"\t1')).toEqual([["項目", "1行目<br>2行目"], ['5" 画面', "1"]]);
    expect(pastedTable("項目\t値\n売上\t")).toEqual([["項目", "値"], ["売上", ""]]);
  });
  it("表でないものは文字のまま", () => {
    for (const t of ["売上\n利益", "a\tb", "•\t売上\n•\t利益", "1.\t集める\n2.\t選ぶ", "l\t売上\nl\t利益", "\t・a\n\t・b", "\ta\n\tb", "a\tb\nc"]) expect(pastedTable(t), t).toBeNull();
  });
});
