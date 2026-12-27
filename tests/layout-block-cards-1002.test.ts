/**
 * layout-block-cards-1002.test.ts — #1002 の 3: ```layout ブロックのカードを足す・消す・並べ替える、1 行に並べる数を変える。
 * カード 1 枚ぶんの原文をそのまま動かすので、カードの中とほかの部分は 1 文字も変わらない。
 */
import { describe, it, expect } from "vitest";
import { addLayoutCard, deleteLayoutCard, layoutCards, moveLayoutCard, setLayoutColumns } from "../src/engine/layout-block-cards";
import { layoutTextFields } from "../src/engine/layout-block-text";
import { parseLayoutBlock, type LNode } from "../src/engine/layout-block-parse";

const NEW = { heading: "見出し", body: "内容" };
const card = (h: string, extra = "") => `  <div style="padding:8px">${extra}\n    <icon name="zap"/>\n    <h3>${h}</h3>\n    <p>${h}の説明 &amp; 注</p>\n  </div>`;
const grid = (cols: string, ...cards: string[]) => `<div style="display:grid; grid-template-columns:${cols}; gap:24px">\n${cards.join("\n")}\n</div>`;
const [A, B, C] = ["甲", "乙", "丙"].map((h) => card(h));
const G3 = grid("repeat(3, 1fr)", A, B, C);
const heads = (src: string) => layoutTextFields(src)!.filter((f) => f.tag === "h3").map((f) => f.text);
const clean = (src: string) => { expect(parseLayoutBlock(src).issues, src).toEqual([]); return src; };

describe("#1002 並べ替え", () => {
  it("カードの原文が入れ替わるだけ。戻すと原文と一致する", () => {
    const next = clean(moveLayoutCard(G3, 1, 1)!);
    expect(next).toBe(grid("repeat(3, 1fr)", B, A, C));
    expect(moveLayoutCard(next, 2, -1)).toBe(G3);
  });
  it("端では動かない", () => {
    expect(moveLayoutCard(G3, 1, -1)).toBeNull();
    expect(moveLayoutCard(G3, 3, 1)).toBeNull();
  });
  it("段をまたいで入れ替えられる", () => {
    const src = `<div>\n<div style="display:flex">\n${A}\n${B}\n</div>\n<div style="display:flex">\n${C}\n${card("丁")}\n</div>\n</div>`;
    expect(heads(clean(moveLayoutCard(src, 2, 1)!))).toEqual(["甲", "丙", "乙", "丁"]);
  });
  it("間の矢印は動かない", () => {
    const arrow = '  <icon name="arrow-right"/>';
    const src = `<div style="display:flex">\n${[A, arrow, B, arrow, C].join("\n")}\n</div>`;
    expect(moveLayoutCard(src, 1, 1)).toBe(`<div style="display:flex">\n${[B, arrow, A, arrow, C].join("\n")}\n</div>`);
  });
});

describe("#1002 削除", () => {
  it("1 行に収まっていた並びは、列の数も合わせる（空きを作らない）", () => {
    expect(clean(deleteLayoutCard(G3, 2)!)).toBe(grid("repeat(2, 1fr)", A, C));
    expect(deleteLayoutCard(G3, 1)).toBe(grid("repeat(2, 1fr)", B, C));
    expect(deleteLayoutCard(G3, 3)).toBe(grid("repeat(2, 1fr)", A, B));
  });
  it("何段かに折り返す並びは、列の数を変えない", () => {
    expect(deleteLayoutCard(grid("repeat(2, 1fr)", A, B, C), 3)).toBe(grid("repeat(2, 1fr)", A, B));
  });
  it("間の矢印も 1 つ消える", () => {
    const arrow = '  <icon name="arrow-right"/>';
    const row = (...x: string[]) => `<div style="display:flex">\n${x.join("\n")}\n</div>`;
    const src = row(A, arrow, B, arrow, C);
    expect(deleteLayoutCard(src, 1)).toBe(row(B, arrow, C));
    expect(deleteLayoutCard(src, 2)).toBe(row(A, arrow, C));
    expect(deleteLayoutCard(src, 3)).toBe(row(A, arrow, B));
  });
  it("2 枚までは消せない（1 枚だとカードの並びとして読めなくなる）", () => {
    expect(deleteLayoutCard(grid("1fr 1fr", A, B), 1)).toBeNull();
    const rows = `<div>${grid("1fr 1fr", A, B)}${grid("repeat(3, 1fr)", A, B, C)}</div>`;
    const { deletable } = layoutCards(rows)!;
    expect(deletable).toEqual([false, false, true, true, true]);
    deletable.forEach((ok, i) => expect(deleteLayoutCard(rows, i + 1) !== null).toBe(ok));
  });
});

describe("#1002 追加", () => {
  it("最後のカードと同じ見た目で、文字は仮の言葉になる", () => {
    const next = clean(addLayoutCard(G3, NEW)!);
    expect(next).toBe(grid("repeat(4, 1fr)", A, B, C, C.replace("丙の説明 &amp; 注", "内容").replace("丙", "見出し")));
    expect(deleteLayoutCard(next, 4)).toBe(G3);
  });
  it("一部だけ太字の文は、最初の部分だけに仮の言葉を入れる", () => {
    const rich = "<div><h3>題</h3><p>売上は <strong>120%</strong> です</p></div>";
    const next = clean(addLayoutCard(`<div>${rich}${rich}</div>`, NEW)!);
    expect(next).toBe(`<div>${rich}${rich}<div><h3>見出し</h3><p>内容<strong></strong></p></div></div>`);
  });
  it("矢印でつないだ並びは、矢印も足す", () => {
    const arrow = '  <icon name="arrow-right"/>';
    const next = addLayoutCard(`<div style="display:flex">\n${[A, arrow, B].join("\n")}\n</div>`, NEW)!;
    expect(next.match(/arrow-right/g)).toHaveLength(2);
    expect(heads(clean(next))).toEqual(["甲", "乙", "見出し"]);
  });
  it("折り返す並び・幅の違う列は、列の数を変えない", () => {
    expect(addLayoutCard(grid("repeat(2, 1fr)", A, B, C), NEW)).toContain("repeat(2, 1fr)");
    expect(addLayoutCard(grid("2fr 1fr", A, B), NEW)).toContain("grid-template-columns:2fr 1fr;");
  });
});

describe("#1002 手順の番号", () => {
  const step = (n: string, h: string) => `<div><div style="background:var(--accent1)"><p>${n}</p></div><h3>${h}</h3></div>`;
  const row = (...x: string[]) => `<div style="display:flex">${x.join("")}</div>`;
  it("全カードが順番どおりの番号で始まるなら、番号は場所に付いたまま", () => {
    const src = row(step("1", "甲"), step("2", "乙"), step("3", "丙"));
    expect(moveLayoutCard(src, 1, 1)).toBe(row(step("1", "乙"), step("2", "甲"), step("3", "丙")));
    expect(deleteLayoutCard(src, 1)).toBe(row(step("1", "乙"), step("2", "丙")));
    expect(addLayoutCard(src, NEW)).toBe(row(step("1", "甲"), step("2", "乙"), step("3", "丙"), step("4", "見出し")));
  });
  it("01 のような書き方も保つ", () => {
    expect(moveLayoutCard(row(step("01", "甲"), step("02", "乙")), 1, 1)).toBe(row(step("01", "乙"), step("02", "甲")));
  });
  it("番号でない数字（件数など）は、カードと一緒に動く", () => {
    expect(moveLayoutCard(row(step("120", "甲"), step("80", "乙")), 1, 1)).toBe(row(step("80", "乙"), step("120", "甲")));
  });
});

describe("#1002 1 行に並べる数", () => {
  const colsOf = (src: string) => { const n = parseLayoutBlock(src).root.children[0] as LNode & { t: "box" }; return n.style.cols; };
  it("読み書き。変わるのはその値だけで、戻すと原文と一致する", () => {
    expect(layoutCards(G3)).toMatchObject({ count: 3, columns: 3 });
    const next = clean(setLayoutColumns(G3, 2)!);
    expect(next).toBe(G3.replace("repeat(3, 1fr)", "repeat(2, 1fr)"));
    expect(colsOf(next)).toEqual([1, 1]);
    expect(setLayoutColumns(next, 3)).toBe(G3);
  });
  it("列で並べていない・段が分かれている・カードが無いときは、列の数を出さない", () => {
    expect(layoutCards(`<div style="display:flex">${A}${B}</div>`)).toMatchObject({ count: 2, columns: undefined });
    expect(layoutCards(`<div>${grid("1fr 1fr", A, B)}${grid("1fr 1fr", A, C)}</div>`)).toMatchObject({ count: 4, columns: undefined });
    expect(layoutCards("<div><p>a</p></div>")).toMatchObject({ count: 0 });
    expect(layoutCards("<div><p>a</p>")).toBeNull();
  });
});
