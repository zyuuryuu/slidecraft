/**
 * body-form.test.ts — 印（<!-- kpi --> など）の無い本文を、形に合う欄に分けて直す。
 *  1. 見分け方 2. 直した所だけが変わる 3. samples/ の全スライドで、開くだけ・同じ値の書き戻しでは 1 文字も変わらない
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join, resolve } from "path";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { paragraphsToText, textToParagraphs } from "../src/engine/field-text";
import { readGroupItem, writeGroupItem, setItemBody, itemBody } from "../src/engine/group-form";
import { readRow, writeRow, commonRows, rowsFit } from "../src/engine/item-rows";
import { joinParts, pairParts, setPart } from "../src/engine/line-parts";
import {
  addBodyItem, bodyParagraphs, deleteBodyItem, groupParagraphs, hasShape, isBodyOf, moveBodyItem, readBody, setBodyItem, setLine,
  type BodyForm, type HeadedBlock, type LinesBlock,
} from "../src/engine/body-form";

const read = (text: string) => readBody(textToParagraphs(text));
const text = (f: BodyForm) => paragraphsToText(bodyParagraphs(f));
const fields = (parts: readonly string[]) => parts.filter((_, i) => i % 2 === 1);
/** どのブロックも、欄の値だけにして見る。 */
const view = (f: BodyForm) => f.blocks.map((b) => {
  if (b.type === "lines") return [b.shape, ...b.items.map((i) => fields(i.parts!))];
  if (b.type !== "headed") return [b.type, paragraphsToText(b.items[0].paragraphs)];
  return [b.shape, ...b.items.map((i) => {
    const g = readGroupItem(b.shape, groupParagraphs(b, i))!;
    const rows = b.rows?.names.map((n) => `${n}=${readRow(itemBody(b.shape, groupParagraphs(b, i))!, n)}`);
    return [g.heading, ...(g.value !== undefined ? [g.value] : []), ...(rows ?? [g.body])];
  })];
});
const line = (f: BodyForm, b: number, k: number, field: number, v: string) => setLine(f, b, k, setPart((f.blocks[b] as LinesBlock).items[k].parts!, field, v));
const part = (f: BodyForm, b: number, k: number, field: "heading" | "body" | "value", v: string) => {
  const block = f.blocks[b] as HeadedBlock;
  return setBodyItem(f, b, k, writeGroupItem(block.shape, groupParagraphs(block, block.items[k]), field, v));
};
const row = (f: BodyForm, b: number, k: number, name: string, v: string) => {
  const block = f.blocks[b] as HeadedBlock;
  const ps = groupParagraphs(block, block.items[k]);
  return setBodyItem(f, b, k, setItemBody(block.shape, ps, writeRow(itemBody(block.shape, ps)!, block.rows!, name, v)));
};

describe("見分ける形", () => {
  it.each<[string, string, unknown[]]>([
    ["名前：内容", "- 田中：案を展開\n- 佐藤: 項目を棚卸し\n- **鈴木**：件数を確認", ["pairs", ["田中", "案を展開"], ["佐藤", "項目を棚卸し"], ["鈴木", "件数を確認"]]],
    ["数字と補足", "- 売上：4.2億円（前年比 +12%）\n- 粗利率：**31.5%**", ["values", ["売上", "4.2億円", "前年比 +12%"], ["粗利率", "31.5%", ""]]],
    ["日付", "7月上旬：要件を固める\n9/15：中間レビュー\n2026-10-31：本番", ["schedule", ["7月上旬", "要件を固める"], ["9/15", "中間レビュー"], ["2026-10-31", "本番"]]],
    ["前→後", "- 3日 → 1時間\n- 紙で回覧 → 画面で承認", ["change", ["3日", "1時間"], ["紙で回覧", "画面で承認"]]],
    ["チェック", "- [x] 会場\n- [ ] 資料", ["checks", ["x", "会場"], [" ", "資料"]]],
    ["番号つき", "1. 集める\n2. 選ぶ", ["step", ["集める"], ["選ぶ"]]],
    ["番号つきと下の箇条書き", "1. 登録する\n  - ボタンを押す\n  - 最初だけ\n2. 頼む", ["step", ["登録する", "ボタンを押す\n最初だけ"], ["頼む", ""]]],
    ["見出し＋短い数字", "### 導入社数\n120社\n前年の2倍\n\n### 継続率\n98%", ["kpi", ["導入社数", "120社", "前年の2倍"], ["継続率", "98%", ""]]],
    ["2 案の見出し", "### A案：内製\n- 安い\n\n### B案：外注\n- 早い", ["compare", ["A案：内製", "安い"], ["B案：外注", "早い"]]],
    ["見出し＋本文", "### 速い\n- 待たない\n\n### 軽い\n- 入れるだけ", ["card", ["速い", "待たない"], ["軽い", "入れるだけ"]]],
    ["共通の行名", "### 要件\n- 担当：田中\n- 期限：7月末\n\n### 設計\n- 担当：佐藤\n\n### 実装\n- 担当：山本\n- 期限：9月末",
      ["card", ["要件", "担当=田中", "期限=7月末"], ["設計", "担当=佐藤", "期限="], ["実装", "担当=山本", "期限=9月末"]]],
  ])("%s", (_, src, expected) => {
    const f = read(src);
    expect(view(f)).toEqual([expected]);
    expect(text(f)).toBe(src);
  });
  it("種類の違う節は、節ごとにその中身に合う欄", () => {
    const f = read("前置き\n\n### 決定\n- 定例は水曜\n- 窓口は一本化\n\n### 宿題\n- 田中：日程案\n- 佐藤：一覧\n\n### 次回\n来週水曜に集まる。");
    expect(view(f).map((b) => b[0])).toEqual(["text", "heading", "text", "heading", "pairs", "heading", "text"]);
  });
  it("1 つでも合わない行があれば分けない。文・時刻・URL は「名前：内容」と読まない", () => {
    expect(hasShape(read("- 田中：日程案\n- 資料は共有フォルダに置く\n  - 週末まで\n- 予算"))).toBe(false);
    for (const l of ["14:00-15:10 会議室B", "https://example.com/a", "これは文です。続き：補足", "**重要**な点を先に言う", "売上：", "- "]) {
      expect(hasShape(read(`- ${l}\n- ${l}`)), l).toBe(false);
    }
    expect(hasShape(read(""))).toBe(false);
  });
});

describe("書く", () => {
  it("直した欄の文字だけが変わり、書いた人の記号は残る", () => {
    const src = "- **売上**: 4.2億円 (前年比 +12%)\n- 粗利率：**31.5%**";
    const f = read(src);
    expect(text(line(f, 0, 0, 1, "5億円"))).toBe(src.replace("4.2億円", "5億円"));
    expect(text(line(f, 0, 1, 1, "40%"))).toBe(src.replace("31.5%", "40%"));
    expect(text(line(f, 0, 1, 2, "過去最高"))).toBe(`${src}（過去最高）`);
    expect(text(line(f, 0, 0, 2, ""))).toBe(src.replace(" (前年比 +12%)", ""));
  });
  it("空にして打ち直すと元に戻る。空の間、囲みの記号だけが残ることはない", () => {
    const src = "- **甲**：1つ目の話\n- 乙：2つ目の話";
    const cleared = line(read(src), 0, 0, 0, "");
    expect(text(cleared)).not.toContain("**");
    expect(text(line(cleared, 0, 0, 0, "甲"))).toBe(src);
  });
  it("見出し・内容・下の箇条書き", () => {
    const src = "1. 登録する\n  - 押す\n2. 頼む";
    expect(text(part(read(src), 0, 0, "heading", "申し込む"))).toBe(src.replace("登録する", "申し込む"));
    expect(text(part(read(src), 0, 0, "body", "押す\n  深い項目"))).toBe("1. 登録する\n  - 押す\n    - 深い項目\n2. 頼む");
    expect(text(part(read(src), 0, 1, "body", "原稿を渡す"))).toBe(`${src}\n  - 原稿を渡す`);
    const k = "### 社数\n120社\n\n### 率\n98%";
    expect(text(part(read(k), 0, 0, "value", "150社"))).toBe(k.replace("120", "150"));
  });
  it("共通の行名: 消すと行が無くなり、無い行は欄の順に入る", () => {
    const src = "### 甲\n- 担当: 田中\n- 期限: 7月\n\n### 乙\n- 担当: 佐藤\n- 期限: 8月\n\n### 丙\n- 期限: 9月";
    expect(text(row(read(src), 0, 0, "期限", ""))).toBe(src.replace("\n- 期限: 7月", ""));
    expect(text(row(read(src), 0, 2, "担当", "山本"))).toBe(src.replace("### 丙\n", "### 丙\n- 担当: 山本\n"));
  });
  it("並べ替え・削除・追加: 番号と空行は保たれ、空の項目は書き出さない", () => {
    const src = "前置き\n\n1. 甲\n2. 乙\n3. 丙\n\n後書き";
    const f = read(src);
    expect(text(moveBodyItem(f, 1, 2, -1))).toBe("前置き\n\n1. 甲\n2. 丙\n3. 乙\n\n後書き");
    expect(moveBodyItem(f, 1, 2, 1)).toEqual(f);
    expect(text(deleteBodyItem(f, 1, 0))).toBe("前置き\n\n1. 乙\n2. 丙\n\n後書き");
    const added = addBodyItem(f, 1);
    expect(isBodyOf(added, textToParagraphs(src))).toBe(true);
    expect(text(line(added, 1, 3, 0, "丁"))).toBe("前置き\n\n1. 甲\n2. 乙\n3. 丙\n4. 丁\n\n後書き");
    const cards = "### 速い\n- 待たない\n\n### 軽い\n- 入れるだけ";
    expect(text(part(addBodyItem(read(cards), 0), 0, 2, "heading", "安い"))).toBe(`${cards}\n\n### 安い`);
    expect(text(line(addBodyItem(read("- [x] 甲"), 0), 0, 1, 1, "乙"))).toBe("- [x] 甲\n- [ ] 乙");
  });
});

describe("部品", () => {
  it("行は、分けてつなぐと元の行", () => {
    for (const l of ["売上：4.2億円", "**売上：** 4.2億円", "A — B", "a: b", "3日→1時間", "期限："]) expect(joinParts(pairParts(l)!)).toBe(l);
  });
  it("行の名前は、欄が開いている間に消えても合ったまま", () => {
    const bodies = ["- 担当：田中\n- 期限：7月", "- 担当：佐藤\n- 期限：8月"].map(textToParagraphs);
    const rows = commonRows(bodies)!;
    expect(rowsFit(rows, [writeRow(bodies[0], rows, "期限", ""), []])).toBe(true);
    expect(rowsFit(rows, [textToParagraphs("- 場所：東京"), bodies[1]])).toBe(false);
  });
});

// ── 同梱の原稿 ──
const SAMPLES = resolve(__dirname, "../samples");
const files = [SAMPLES, join(SAMPLES, "full")].flatMap((d) => readdirSync(d).filter((n) => n.endsWith(".md") && n !== "README.md").map((n) => join(d, n)));
const slides = files.flatMap((f) => parseMd(readFileSync(f, "utf8")).slides.map((s, i) => ({ name: `${f.slice(SAMPLES.length + 1)}#${i + 1}`, slide: s })));
const bodies = slides.flatMap(({ name, slide }) => slide.placeholders.filter((p) => /^[1-9]$/.test(p.idx)).map((p) => ({ name: `${name} idx${p.idx}`, slide, idx: p.idx, ps: p.paragraphs })));

describe("samples/ のすべての本文", () => {
  it("開くだけなら段落はそのまま。同じ値の書き戻しでも変わらない", () => {
    expect(bodies.length).toBeGreaterThan(100);
    let split = 0;
    for (const { name, ps } of bodies) {
      const f = readBody(ps);
      expect(bodyParagraphs(f), name).toEqual(ps);
      f.blocks.forEach((b, n) => b.items.forEach((item, k) => {
        if (b.type === "lines") {
          expect(bodyParagraphs(setLine(f, n, k, item.parts!)), name).toEqual(ps);
          split++;
        }
        if (b.type !== "headed") return;
        split++;
        const g = groupParagraphs(b, item);
        const read = readGroupItem(b.shape, g)!;
        expect(bodyParagraphs(setBodyItem(f, n, k, g)), name).toEqual(ps);
        expect(bodyParagraphs(setBodyItem(f, n, k, writeGroupItem(b.shape, g, "heading", read.heading))), name).toEqual(ps);
        if (read.mode) expect(bodyParagraphs(setBodyItem(f, n, k, writeGroupItem(b.shape, g, "body", read.body, read.mode))), name).toEqual(ps);
      }));
    }
    expect(split).toBeGreaterThan(20);
  });
  it("1 つの欄に書き足すと、Markdown ではその 1 行だけが変わる（書き出して読み直しても同じ）", () => {
    const mdOf = (slide: (typeof slides)[number]["slide"]) => serializeMd({ slides: [slide] });
    for (const { name, slide, idx, ps } of bodies) {
      const f = readBody(ps);
      const before = mdOf(slide);
      f.blocks.forEach((b, n) => {
        if (b.type !== "lines") return;
        b.items.forEach((item, k) => {
          const field = b.shape === "checks" ? 1 : 0;
          const next = setLine(f, n, k, setPart(item.parts!, field, `${item.parts![field * 2 + 1]}追記`));
          const after = mdOf({ ...slide, placeholders: slide.placeholders.map((p) => (p.idx === idx ? { ...p, paragraphs: bodyParagraphs(next) } : p)) });
          const [x, y] = [before.split("\n"), after.split("\n")];
          expect(y.length, name).toBe(x.length);
          expect(y.filter((l, i) => l !== x[i]), name).toHaveLength(1);
        });
      });
    }
  });
});
