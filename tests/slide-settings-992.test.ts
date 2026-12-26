/**
 * slide-settings-992.test.ts — #992: スライドの設定（並べ方・章の区切り・見せ方・ノート）を変えると、
 * Markdown の該当行だけが変わり、もう一度読み込んでも同じスライドになる。
 */
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd, type SerializeTemplate } from "../src/engine/md-serializer";
import { loadTemplate, type TemplateData } from "../src/engine/template-loader";
import { buildCatalog, type LayoutCatalog } from "../src/engine/template-catalog";
import { paragraphsToText } from "../src/engine/field-text";
import type { SlideIR } from "../src/engine/slide-schema";
import { arrangeBlock, setArrange, setNotes, setSectionBreak, setSlideStyle, styleBlock, type SlideContext } from "../src/engine/slide-settings";

const TABLE = "| 項目 | 値 |\n|---|---|\n| 売上 | 120 |";
const DIAGRAM = "```diagram\ntype: flowchart\nnodes:\n  - id: a\n    label: 受付\n```";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

let tpl: TemplateData;
let catalog: LayoutCatalog;
let st: SerializeTemplate;
let ctx: SlideContext;
beforeAll(async () => {
  tpl = await loadTemplate(readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")));
  catalog = buildCatalog(tpl);
  st = { catalog, layouts: tpl.layouts };
  ctx = { slideIndex: 1, totalSlides: 3, catalog, layouts: tpl.layouts };
});

const slideOf = (md: string) => parseMd(md).slides[0];
/** 前後に 1 枚ずつ置いて書き出す（ノートが次のスライドを巻き込むかも見える）。 */
const deckMd = (s: SlideIR, t?: SerializeTemplate) => serializeMd({ slides: [slideOf("# 前\n\n- a"), s, slideOf("# 次\n\n- z")] }, t);
const content = (s: SlideIR) => JSON.parse(JSON.stringify({ ...s, sourceLineStart: 0, sourceLineEnd: 0 }));
const lines = (md: string) => md.split("\n");
/** a にだけある行・b にだけある行（空行は数えない）。 */
function changed(a: string, b: string) {
  const minus = (x: string[], y: string[]) => { const rest = [...y]; return x.filter((l) => { const i = rest.indexOf(l); if (i >= 0) rest.splice(i, 1); return i < 0 && l.trim() !== ""; }); };
  return { removed: minus(lines(a), lines(b)), added: minus(lines(b), lines(a)) };
}
function expectOnly(before: SlideIR, after: SlideIR, diff: { removed: string[]; added: string[] }) {
  for (const t of [undefined, st]) {
    const md = deckMd(after, t);
    expect(changed(deckMd(before, t), md)).toEqual(diff);
    const again = parseMd(md).slides;
    expect(again.length).toBe(3);
    expect(content(again[1])).toEqual(content(after));
    expect(serializeMd({ slides: again }, t)).toBe(md);
  }
}

describe("並べ方", () => {
  for (const [name, visual] of [["表", TABLE], ["図", DIAGRAM], ["画像", `![画面](${PNG})`]] as const) {
    it(`本文＋${name}: 付ける・替える・外すで 1 行だけ変わる`, () => {
      const plain = slideOf(`# T\n\n- 本文\n\n${visual}`);
      const stack = setArrange(plain, "stack");
      // 横並びの本文＋図・表は書き出しで `<!-- col -->` の 2 列になる。並べると列ではなくなるので、その区切りだけは消える。
      const cols = (t?: SerializeTemplate) => lines(deckMd(plain, t)).filter((l) => l === "<!-- col -->");
      for (const t of [undefined, st]) expect(changed(deckMd(plain, t), deckMd(stack, t))).toEqual({ removed: cols(t), added: ["<!-- arrange: stack -->"] });
      expectOnly(stack, setArrange(stack, "fill"), { removed: ["<!-- arrange: stack -->"], added: ["<!-- arrange: fill -->"] });
      expect(content(setArrange(stack, undefined))).toEqual(content(plain));
    });
  }
  it("効かないスライドは理由を返す（既存の判定 arrangeSkip を使う）", () => {
    const code = (md: string, c?: SlideContext) => arrangeBlock(slideOf(md), "stack", c)?.code;
    expect(code("# T\n\n- 本文")).toBe("noFigure");
    expect(code(`# T\n\n${TABLE}`)).toBe("noText");
    expect(code(`# T\n\n- 本文\n\n${TABLE}\n\n${DIAGRAM}`)).toBe("manyFigures");
    expect(code("# T\n\n- 本文\n\n```python\na\n```")).toBe("codeFigure");
    expect(code(`# T\n\n<!-- card -->\n### A\n- 1\n\n![画面](${PNG})`)).toBe("group");
    // いまは横並び（2 列のレイアウト）でも、並べたときに選ばれる 1 枠のレイアウトで判定する
    expect(code(`# T\n\n- 本文\n\n${TABLE}`, ctx)).toBeUndefined();
    const two = tpl.layouts.find((l) => l.name.startsWith("Column.2"))!.name;
    expect(arrangeBlock({ ...slideOf(`# T\n\n- 本文\n\n${TABLE}`), layout: two }, "stack", ctx)).toEqual({ code: "layoutBodies", bodies: 2 });
  });
});

it("章の区切り: 1 行だけ変わる", () => {
  for (const md of ["# 第 1 章", "# T\n\n- 本文", "# T\n\n<!-- step -->\n### A\n- 1\n\n<!-- step * -->\n### B\n- 2"]) {
    const plain = slideOf(md);
    const on = setSectionBreak(plain, true);
    expectOnly(plain, on, { removed: [], added: ["<!-- section -->"] });
    expect(content(setSectionBreak(on, false))).toEqual(content(plain));
  }
});

it("並べ方つきの本文＋図は、書き出して読み直しても並べ方が残る（以前は 2 列として書かれて消えた）", () => {
  const md = `<!-- arrange: fill -->\n# T\n\n- 本文\n\n${DIAGRAM}\n`;
  expect(serializeMd(parseMd(md))).toBe(md);
});

describe("見せ方", () => {
  for (const body of ["大きな 1 文", "引用文\n\n— 誰か", "— 誰か", "1 行目\n2 行目\n\n-- 誰か"]) {
    it(`${JSON.stringify(body)}: ふつう → 大きな 1 文 → 引用 → ふつう`, () => {
      const plain = slideOf(`# T\n\n${body}`);
      const statement = setSlideStyle(plain, "statement");
      expectOnly(plain, statement, { removed: [], added: ["<!-- statement -->"] });
      const quote = setSlideStyle(statement, "quote");
      expectOnly(statement, quote, { removed: ["<!-- statement -->"], added: ["<!-- quote -->"] });
      expect(content(quote)).toEqual(content(slideOf(`<!-- quote -->\n# T\n\n${body}`)));
      expectOnly(quote, setSlideStyle(quote, undefined), { removed: ["<!-- quote -->"], added: [] });
      expect(content(setSlideStyle(quote, undefined))).toEqual(content(plain));
    });
  }
  it("下に結論の行があるときは、読み取りと同じく名前の行を本文に残す", () => {
    const plain = slideOf("# T\n\n引用文\n\n— 誰か\n\nTakeaway: 結論");
    expectOnly(plain, setSlideStyle(plain, "quote"), { removed: [], added: ["<!-- quote -->"] });
  });
  it("効かないスライドは理由を返す", () => {
    expect(styleBlock(slideOf("# T\n\n<!-- kpi -->\n### A\n1"), "statement", ctx)).toBe("group");
    expect(styleBlock(slideOf("# T\n\n<!-- col -->\n- a\n\n<!-- col -->\n- b"), "quote", ctx)).toBe("columns");
    expect(styleBlock(slideOf(`# T\n\n大きな 1 文\n\n${TABLE}`), "statement", ctx)).toBe("figure");
    const one = slideOf("# T\n\n大きな 1 文");
    const hasRole = (role: string) => catalog.some((e) => e.role === role);
    expect(styleBlock(one, "statement", ctx)).toBe(hasRole("statement") ? undefined : "noLayout");
    const content1 = catalog.find((e) => e.role === "content")!.name;
    expect(styleBlock({ ...one, layout: content1 }, "statement", ctx)).toBe("pinned");
    expect(styleBlock(one, "statement", { ...ctx, catalog: catalog.filter((e) => e.role !== "statement") })).toBe("noLayout");
    expect(styleBlock(setSlideStyle(slideOf("# T\n\n引用文\n\n— 誰か"), "quote"), "statement", undefined)).toBeUndefined();
  });
});

describe("ノート", () => {
  const plain = () => slideOf("# T\n\n- 本文");
  it("足す・直す・消す", () => {
    const one = setNotes(plain(), "最初に話すこと");
    expectOnly(plain(), one, { removed: [], added: ["<!-- note -->", "最初に話すこと"] });
    expectOnly(one, setNotes(one, "最初に話すこと\n- 次に"), { removed: [], added: ["- 次に"] });
    expect(content(setNotes(one, " \n"))).toEqual(content(plain()));
  });
  for (const text of [
    "<!-- section -->", "<!-- note -->\n続き", "<!-- mark: circle cell=1,1 -->", "<!-- a --><!-- b -->", "前\n<!-- 閉じない\n後 -->\n終わり",
    "前\n---\n後", "---", "前\n```\n閉じないまま", "```\n---\n```\n後", "```\n- a\n```\n前\n---\n```js", "Takeaway: 本文ではない\n# 題名ではない\n| a | b |",
  ]) {
    it(`記法に見える文字がノートのまま残る: ${JSON.stringify(text)}`, () => {
      const s = setNotes(plain(), text);
      for (const t of [undefined, st]) {
        const again = parseMd(deckMd(s, t)).slides;
        expect(again.length).toBe(3);
        expect(content(again[1])).toEqual(content(s));
        expect(paragraphsToText(again[1].notes!)).toBe(text);
        expect(content(again[2])).toEqual(content(slideOf("# 次\n\n- z")));
      }
    });
  }
  it("既にある原稿のノート（閉じた ``` の中の --- を含む）は 1 文字も変わらない", () => {
    const md = "# T\n\n- 本文\n\n<!-- note -->\n話す\n```\n---\nx\n```\n終わり\n";
    expect(serializeMd(parseMd(md))).toBe(md);
  });
});
