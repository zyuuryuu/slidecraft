/**
 * layout-block-look-1002.test.ts — #1002: ```layout ブロックのアイコンと色を、原文のその値だけ差し替えて直す。
 * 原文のほかの部分（空白・属性の順・ほかのカード）は 1 文字も変えない。
 */
import { describe, it, expect } from "vitest";
import { LAYOUT_TOKENS, layoutLooks, setLayoutColor, setLayoutIcon, type LayoutLook } from "../src/engine/layout-block-look";
import { parseLayoutBlock, type LNode } from "../src/engine/layout-block-parse";
import { layoutTextFields } from "../src/engine/layout-block-text";
import { LUCIDE_ICONS } from "../src/engine/lucide-icons";
import ja from "../src/i18n/locales/ja.json";
import en from "../src/i18n/locales/en.json";

const card = (icon: string, h: string) => `  <div style="background:color-mix(in srgb, var(--accent1) 12%, white); padding:28px;  display:flex; flex-direction:column">
    <icon  name="${icon}" style="color:var(--accent1); width:56px"/>
    <h3>${h}</h3>
  </div>`;
const CARDS3 = `<div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:24px">
${card("layers", "一")}
${card("rocket", "二")}
${card("shield", "三")}
</div>`;
const looks = (src: string): LayoutLook[] => { const l = layoutLooks(src); expect(l, src).not.toBeNull(); return l!; };
const of = (src: string, kind: LayoutLook["kind"], card?: number) => looks(src).find((l) => l.kind === kind && (card === undefined || l.card === card))!;
const nodes = (src: string): LNode[] => {
  const { root, issues } = parseLayoutBlock(src);
  expect(issues, src).toEqual([]);
  const all = (n: LNode): LNode[] => [n, ...(n.t === "box" ? n.children.flatMap(all) : [])];
  return all(root);
};

describe("#1002 何を直せるか", () => {
  it("カードごとに、地の色とアイコン", () => {
    expect(looks(CARDS3).map((l) => [l.card, l.kind, l.kind === "icon" ? l.name : "", l.color?.token])).toEqual([
      [1, "ground", "", "accent1"], [1, "icon", "layers", "accent1"],
      [2, "ground", "", "accent1"], [2, "icon", "rocket", "accent1"],
      [3, "ground", "", "accent1"], [3, "icon", "shield", "accent1"],
    ]);
  });
  it("カードの番号は、文字の欄と同じ（R8）", () => {
    const c = '<div style="background:var(--bg2)"><icon name="zap"/><h3>a</h3></div>';
    const src = `<div><h2>題</h2><div>${c}${c}</div><div>${c}${c}</div></div>`;
    const texts = layoutTextFields(src)!.filter((f) => f.tag === "h3").map((f) => f.card);
    expect(looks(src).filter((l) => l.kind === "icon").map((l) => l.card)).toEqual(texts);
    expect(looks(src).filter((l) => l.kind === "ground").map((l) => l.card)).toEqual(texts);
  });
  it("カードの中の色付きの箱（番号の丸など）は別に、カードの外の箱はカードなしで", () => {
    const c = '<div><div style="background:var(--accent2); border-radius:20px"><p>1</p></div><h3>a</h3></div>';
    expect(looks(`<div style="background:var(--bg2)">${c}${c}</div>`).map((l) => [l.card, l.kind])).toEqual([[undefined, "ground"], [1, "part"], [2, "part"]]);
  });
  it("原文に無い色は undefined（継いだ色で描かれる）", () => {
    expect(of('<div><icon name="zap"/></div>', "icon").color).toBeUndefined();
    expect(looks("<div><p>a</p></div>")).toEqual([]);
  });
  it("別名の色（primary など）は、テーマの場所の名前で返す", () => {
    expect(of('<div style="background:var(--primary)"><p>a</p></div>', "ground").color?.token).toBe("accent1");
  });
  it("読めない原文は null", () => {
    for (const src of ["<div><icon name=\"zap\"/>", '<div><table>x</table><icon name="zap"/></div>']) expect(layoutLooks(src), src).toBeNull();
  });
});

describe("#1002 変わるのはその値だけ", () => {
  it("描けない色の書き方が後ろにあっても、いま効いている値を替える", () => {
    const src = '<div style="background:var(--accent1); background:linear-gradient(var(--accent2), #fff); position:relative"><p>a</p></div>';
    const next = setLayoutColor(src, of(src, "ground"), "accent5");
    expect(next).toBe(src.replace("--accent1", "--accent5"));
    expect(of(next, "ground").color?.token).toBe("accent5");
  });
  it("2 枚目のアイコンを替えると、変わるのはその name の値だけ。戻すと原文と一致する", () => {
    const next = setLayoutIcon(CARDS3, of(CARDS3, "icon", 2), "zap");
    expect(next).toBe(CARDS3.replace('name="rocket"', 'name="zap"'));
    expect(setLayoutIcon(next, of(next, "icon", 2), "rocket")).toBe(CARDS3);
  });
  it("カードの地の色を替えても、薄さ（12%）は残る。戻すと原文と一致する", () => {
    const next = setLayoutColor(CARDS3, of(CARDS3, "ground", 3), "accent4");
    const at = CARDS3.lastIndexOf("background:color-mix(in srgb, var(--accent1)");
    expect(next).toBe(CARDS3.slice(0, at) + CARDS3.slice(at).replace("--accent1", "--accent4"));
    expect(setLayoutColor(next, of(next, "ground", 3), "accent1")).toBe(CARDS3);
  });
  it("アイコンの色を替えても、カードの地の色は変わらない", () => {
    const next = setLayoutColor(CARDS3, of(CARDS3, "icon", 1), "accent2");
    expect(next).toBe(CARDS3.replace('style="color:var(--accent1); width:56px"', 'style="color:var(--accent2); width:56px"'));
  });
  const WRITTEN: Record<string, [string, string]> = {
    "色が無いアイコン": ['<div><icon name="zap"/></div>', '<div><icon name="zap" style="color:var(--accent3)"/></div>'],
    "閉じ方に / が無い": ['<div><icon name="zap"></div>', '<div><icon name="zap" style="color:var(--accent3)"></div>'],
    "style に色が無い": ['<div><icon style="width:56px" name="zap"/></div>', '<div><icon style="color:var(--accent3); width:56px" name="zap"/></div>'],
    "空の style": ['<div><icon name="zap" style=""/></div>', '<div><icon name="zap" style="color:var(--accent3)"/></div>'],
    "単一引用符": ["<div><icon name='zap' style='color: var( --accent1 )'/></div>".replace("( --accent1 )", "(--accent1)"), "<div><icon name='zap' style='color: var(--accent3)'/></div>"],
    "同じ指定が 2 つ（後ろが効く）": ['<div><icon name="zap" style="color:var(--accent1); color:var(--accent2)"/></div>', '<div><icon name="zap" style="color:var(--accent1); color:var(--accent3)"/></div>'],
    "大文字": ['<div><ICON NAME="zap" STYLE="COLOR:VAR(--ACCENT1)"/></div>', '<div><ICON NAME="zap" STYLE="COLOR:VAR(--accent3)"/></div>'],
  };
  for (const [name, [src, want]] of Object.entries(WRITTEN)) {
    it(name, () => {
      const next = setLayoutColor(src, of(src, "icon"), "accent3");
      expect(next).toBe(want);
      expect(nodes(next).find((n) => n.t === "icon")!.style.color).toEqual({ token: "accent3" });
      expect(setLayoutIcon(src, of(src, "icon"), "rocket")).toBe(src.replace("zap", "rocket"));
    });
  }
  it("background と background-color のうち、効いているほうを替える", () => {
    const src = '<div style="background:var(--accent1); background-color:var(--accent2); color:var(--tx1)"><p>a</p></div>';
    expect(setLayoutColor(src, of(src, "ground"), "bg2")).toBe(src.replace("--accent2", "--bg2"));
  });
  it("選べる色とアイコンのどれを書いても、読み取りの指摘は出ない", () => {
    for (const token of LAYOUT_TOKENS) nodes(setLayoutColor(CARDS3, of(CARDS3, "ground", 1), token));
    for (const name of Object.keys(LUCIDE_ICONS)) expect(nodes(setLayoutIcon(CARDS3, of(CARDS3, "icon", 1), name)).some((n) => n.t === "icon" && n.name === name)).toBe(true);
  });
});

it("#1002 アイコンと色のすべてに、日本語と英語の呼び名がある", () => {
  for (const loc of [ja, en]) {
    expect(Object.keys(loc.slideForm.layoutLook.icons).sort()).toEqual(Object.keys(LUCIDE_ICONS).sort());
    expect(Object.keys(loc.slideForm.layoutLook.colors).sort()).toEqual([...LAYOUT_TOKENS].sort());
  }
  expect(new Set(Object.values(ja.slideForm.layoutLook.icons)).size).toBe(Object.keys(LUCIDE_ICONS).length);
});
