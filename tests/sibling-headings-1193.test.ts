/**
 * sibling-headings-1193.test.ts — #1193: 1 ページに並んだ `##` は、同じ段の小見出しとして読む（副題にしない・記号を出さない）。
 */
import { describe, it, expect } from "vitest";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { packParagraphs } from "../src/engine/distill";

const GROUPS = "# 3つの方向性\n\n## 配置の見直し\n- 棚を再配置\n\n## 作業支援端末\n- 経路を案内\n\n## 搬送ロボット\n- 棚ごと運ぶ\n";
const slide = (md: string) => parseMd(md).slides[0];
const rows = (md: string, idx = "1") => (slide(md).placeholders.find((p) => p.idx === idx)?.paragraphs ?? [])
  .filter((p) => p.segments.some((s) => s.text)).map((p) => `${p.heading ? "H " : ""}${p.segments.map((s) => s.text).join("")}`);
const subtitle = (md: string) => rows(md, "16").join();

describe("#1193 並んだ ## は小見出し", () => {
  it("中身のある ## が 2 つ以上なら、全部が本文の見出しになる", () => {
    expect(rows(GROUPS)).toEqual(["H 配置の見直し", "棚を再配置", "H 作業支援端末", "経路を案内", "H 搬送ロボット", "棚ごと運ぶ"]);
    expect(subtitle(GROUPS)).toBe("");
  });
  it("書き戻して読み直しても同じ", () => {
    const deck = parseMd(GROUPS);
    const again = serializeMd(deck);
    expect(parseMd(again).slides[0].placeholders).toEqual(deck.slides[0].placeholders);
    expect(serializeMd(parseMd(again))).toBe(again);
  });
  it("## が 1 つなら今までどおり副題", () => {
    expect(subtitle("# 題\n\n## 副題\n\n- a\n")).toBe("副題");
    expect(rows("# 題\n\n## 副題\n\n- a\n")).toEqual(["a"]);
  });
  it("下に中身の無い最初の ## は副題のまま、残りが小見出し", () => {
    const md = "# 題\n\n## 副題\n\n## 一つ目\n- a\n\n## 二つ目\n- b\n";
    expect(subtitle(md)).toBe("副題");
    expect(rows(md)).toEqual(["H 一つ目", "a", "H 二つ目", "b"]);
  });
  it("> の副題と並べて使える", () => {
    const md = GROUPS.replace("\n\n## 配置", "\n> 試算つき\n\n## 配置");
    expect(subtitle(md)).toBe("試算つき");
    expect(rows(md)[0]).toBe("H 配置の見直し");
  });
  it("コードの中の ## は数えず、変えない", () => {
    const md = "# 題\n\n## 副題\n\n```yaml\n## a\n## b\n```\n";
    expect(subtitle(md)).toBe("副題");
    expect(slide(md).codeBlock?.content ?? JSON.stringify(slide(md))).toContain("## a");
  });
});

describe("#1193 ページ分割と小見出し", () => {
  const box = { charsPerLine: 20, maxLines: 4 };
  const packed = (md: string) => packParagraphs(slide(md).placeholders.find((p) => p.idx === "1")!.paragraphs, box)
    .map((c) => c.map((p) => p.segments.map((s) => s.text).join("")));
  it("見出しだけをページの下に残さず、続きのページは空行から始めない", () => {
    expect(packed("# 題\n\n### 一\n- a\n- b\n### 二\n- c\n- d\n")).toEqual([["一", "a", "b"], ["二", "c", "d"]]);
    expect(packed("# 題\n\n### 一\n- a\n- b\n\n### 二\n\n- c\n")).toEqual([["一", "a", "b"], ["二", "", "c"]]);
  });
  it("1 ページに入る小見出しのまとまりは、途中で切らない", () => {
    expect(packed("# 題\n\n### 一\n- a\n### 二\n- b\n- c\n### 三\n- d\n")).toEqual([["一", "a"], ["二", "b", "c"], ["三", "d"]]);
    expect(packed("# 題\n\n### 一\n- a\n### 二\n- b\n- c\n- d\n- e\n")).toEqual([["一", "a", "二", "b"], ["c", "d", "e"]]); // 1 ページに入らないまとまりは詰める
  });
  it("空行だけのページを作らない", () => {
    const line = (text: string) => ({ segments: [{ text }] });
    expect(packParagraphs([line(""), line("長".repeat(90)), line("")], box).map((c) => c.length)).toEqual([1]);
  });
  it("見出しの前後以外の分け方と文字は変わらない", () => {
    expect(packed("# 題\n\n- a\n- b\n- c\n- d\n- e\n")).toEqual([["a", "b", "c", "d"], ["e"]]);
    expect(packed("# 題\n\n### 見出しだけ\n" + "長".repeat(90) + "\n")).toEqual([["見出しだけ"], ["長".repeat(90)]]);
  });
});
