/**
 * layout-block-text-993.test.ts — #993: ```layout ブロックの文字を、原文のその範囲だけ置き換えて直す。
 * 原文のほかの部分は 1 文字も変えない。`<` や `&` は文字として書き、もう一度読むと同じ文字になる。
 */
import { describe, it, expect } from "vitest";
import { layoutTextFields, setLayoutText } from "../src/engine/layout-block-text";
import { parseLayoutBlock, type LNode } from "../src/engine/layout-block-parse";
import { parseMd } from "../src/engine/md-parser";

const card = (h: string, p: string) => `  <div style="background:color-mix(in srgb, var(--accent1) 12%, white); padding:28px; display:flex; flex-direction:column">
    <icon name="layers" style="color:var(--accent1); width:56px"/>
    <h3>${h}</h3>
    <p>${p}</p>
  </div>`;
const CARDS3 = `<div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:24px">
${card("カードとアイコン", "テンプレートの色で整う")}
${card("赤丸と赤枠", "指して強調できる")}
${card("図と表の同居", "1枚に並べられる")}
</div>`;

const fieldsOf = (src: string) => {
  const f = layoutTextFields(src);
  expect(f, src).not.toBeNull();
  return f!;
};
const edit = (src: string, i: number, text: string) => setLayoutText(src, fieldsOf(src), i, text)!.src;
/** 描画が読む文字（parseLayoutBlock の木）を、出てくる順に。 */
function treeTexts(src: string): string[] {
  const out: string[] = [];
  const walk = (n: LNode): void => { if (n.t === "text") out.push(n.text); else if (n.t === "box") n.children.forEach(walk); };
  walk(parseLayoutBlock(src).root);
  return out;
}

describe("#993 直した文字だけを置き換える", () => {
  it("出てくる順に、カードごとの見出しと本文", () => {
    expect(fieldsOf(CARDS3).map((f) => [f.card, f.tag, f.text])).toEqual([
      [1, "h3", "カードとアイコン"], [1, "p", "テンプレートの色で整う"],
      [2, "h3", "赤丸と赤枠"], [2, "p", "指して強調できる"],
      [3, "h3", "図と表の同居"], [3, "p", "1枚に並べられる"],
    ]);
  });
  it("2 枚目の見出しだけを直すと、原文の差はその文字だけ", () => {
    expect(edit(CARDS3, 2, "丸と枠")).toBe(CARDS3.replace("赤丸と赤枠", "丸と枠"));
  });
  it("前後の改行と字下げは残る", () => {
    expect(edit("<div>\n  <p>\n    前の\n    文\n  </p>\n</div>", 0, "後")).toBe("<div>\n  <p>\n    後\n  </p>\n</div>");
  });
  for (const text of ["A & B", "a < b > c", "&lt;", "&amp;amp;", '"引用" と \'記号\'', "<!-- mark -->", "</p></div>", "<b>太字ではない</b>", "$& $1", "```", "``` layout", "---"]) {
    it(`もう一度読むと同じ文字: ${text}`, () => {
      for (const src of [CARDS3, "<div>\n<p>\n元の文\n</p>\n<h3>次</h3>\n</div>"]) {
        const next = edit(src, 0, text);
        expect(parseLayoutBlock(next).issues).toEqual([]);
        expect(treeTexts(next)).toEqual([text, ...treeTexts(src).slice(1)]);
        // Markdown の囲みも壊さない
        const slides = parseMd(`# T\n\n\`\`\`layout\n${next}\n\`\`\`\n\n---\n\n# 次`).slides;
        expect(slides).toHaveLength(2);
        expect(slides[0].code?.content).toBe(next);
      }
    });
  }
  it("改行は空白になる（1 つの見出し・段落の中に改行の記法は無い）", () => {
    const next = edit(CARDS3, 0, "1 行目\n2 行目");
    expect(next).toBe(CARDS3.replace("カードとアイコン", "1 行目 2 行目"));
    expect(treeTexts(next)[0]).toBe("1 行目 2 行目");
  });
  it("続けて打っても、返ってきた欄の位置のまま次を直せる（途中で空にしても欄は残る）", () => {
    let st = { src: CARDS3, fields: fieldsOf(CARDS3) };
    for (const [i, text] of [[2, ""], [2, "新"], [2, "新しい "], [2, "新しい 名前"], [5, "最後"], [0, "R&D"]] as const) {
      st = setLayoutText(st.src, st.fields, i, text)!;
      expect(st.fields).toHaveLength(6);
      expect(st.fields[i].text).toBe(text);
    }
    expect(st.src).toBe(CARDS3.replace("赤丸と赤枠", "新しい 名前").replace("1枚に並べられる", "最後").replace("カードとアイコン", "R&amp;D"));
  });
  it("空の見出しにも欄があり、書き込める", () => {
    expect(fieldsOf("<div><h3></h3><p> </p></div>").map((f) => f.text)).toEqual(["", ""]);
    expect(treeTexts(edit("<div><h3></h3><p>x</p></div>", 0, "題"))).toEqual(["題", "x"]);
  });
  it("div に直接書いた文字も直せる", () => {
    expect(edit('<div style="padding:8px">文字</div>', 0, "別")).toBe('<div style="padding:8px">別</div>');
  });
});

describe("#993 途中に太字や色が入った文字は、部分ごとの欄", () => {
  const RICH = '<p>売上は <strong>120%</strong> に<span style="color:var(--accent2)">伸びた</span></p>';
  it("部分に分け、境目の空白も持つ", () => {
    const f = fieldsOf(RICH);
    expect(f.map((x) => x.text)).toEqual(["売上は ", "120%", " に", "伸びた"]);
    expect(new Set(f.map((x) => x.element)).size).toBe(1);
    expect(f[1].bold).toBe(true);
    expect(edit(RICH, 1, "130%")).toBe(RICH.replace("120%", "130%"));
  });
  it("つなげると、描画が読む文字と同じ（読み方は 1 つ・R8）", () => {
    for (const src of [RICH, CARDS3, "<h2>\n A <b>B</b>\n C </h2>", "<p>a<!-- c -->b</p>", "<p><b>全部</b></p>"]) {
      const joined: string[] = [];
      for (const f of fieldsOf(src)) joined[f.element] = (joined[f.element] ?? "") + f.text;
      expect(joined).toEqual(treeTexts(src));
    }
  });
});

describe("#993 カードのまとまり", () => {
  const cards = (src: string) => fieldsOf(src).map((f) => f.card);
  it("上の題はカードに入れず、2 段に並べたカードは 1 枚ずつ", () => {
    const c = "<div><h3>a</h3><p>b</p></div>";
    expect(cards(`<div><h2>題</h2><div>${c}${c}</div><div>${c}${c}</div><p>注</p></div>`)).toEqual([undefined, 1, 1, 2, 2, 3, 3, 4, 4, undefined]);
  });
  it("番号の丸と文章が別の箱でも、1 つのカード", () => {
    const c = "<div><div><p>1</p></div><div><h3>a</h3><p>b</p></div></div>";
    expect(cards(`<div>${c}${c}</div>`)).toEqual([1, 1, 1, 2, 2, 2]);
  });
  it("見出しの無いカード（数字と説明）", () => {
    expect(cards("<div><div><p>120</p><p>件</p></div><div><p>80</p><p>人</p></div></div>")).toEqual([1, 1, 2, 2]);
  });
});

describe("読めないものがある原文", () => {
  it("タグの組み立てが読めないと欄を出さない（null）: どこまでが文字か決まらない", () => {
    for (const src of ["<div><p>a</p>", "<div><table>x</table><p>a</p></div>", "<p>1 < 2</p>", "<div><p>a<br>b</p></div>", "<p>a<div>b</div></p>"]) {
      expect(parseLayoutBlock(src).issues.length, src).toBeGreaterThan(0);
      expect(layoutTextFields(src), src).toBeNull();
    }
  });

  // 描かないだけで、文字の場所には関わらないもの: 未対応の CSS・色・アイコン・属性。
  const ODD = `<div class="row" style="display:grid; grid-template-columns:200px 1fr; gap:1rem">
  <div style="background:#123456; box-shadow:0 2px 4px #000; padding:12px"><icon/><h3 id="a">速い</h3><p style="line-height:1.6">すぐ &amp; 確実</p></div>
  <div style="background:var(--accent1); position:relative"><h3>安い</h3><p>費用が<span style="letter-spacing:1px; color:red">半分</span></p></div>
</div>`;
  it("未対応の CSS・色・アイコン・属性だけなら、文字を直せる。変わるのはその文字だけで、戻すと原文と一致する", () => {
    expect(new Set(parseLayoutBlock(ODD).issues.map((i) => i.code))).toEqual(new Set(["css", "color", "icon", "attr"]));
    const fields = layoutTextFields(ODD)!;
    expect(fields.map((f) => [f.card, f.text])).toEqual([[1, "速い"], [1, "すぐ & 確実"], [2, "安い"], [2, "費用が"], [2, "半分"]]);
    fields.forEach((f, i) => {
      const next = setLayoutText(ODD, fields, i, "新しい <文字>")!;
      expect(next.src).toBe(ODD.slice(0, f.start) + "新しい &lt;文字&gt;" + ODD.slice(f.end));
      expect(setLayoutText(next.src, next.fields, i, f.text)!.src).toBe(ODD);
    });
  });
});
