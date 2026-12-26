// @vitest-environment jsdom
/**
 * form-table-marks-code-989.test.tsx — #989 方針 2: スライドのフォームで、表の升目・赤丸と赤枠・コードを直す。
 * 画面の操作 → SlideIR → 書き出した Markdown までを見る。表の計算そのものは tests/table-edit-989.test.ts。
 */
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import ja from "../src/i18n/locales/ja.json";
import SlideEditor from "../src/components/SlideEditor";
import { parseMd, parseMdReport } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import type { SlideIR } from "../src/engine/slide-schema";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const TABLE = "| 形式 | 場面 | 受け手 |\n| --- | --- | --- |\n| PowerPoint | 直す | 編集 |\n| PDF | 送る | 読む |\n| PNG | 貼る | 見る |\n<!-- mark: rect cell=3,1:4,3 -->";
const DIAGRAM = "```diagram\ntype: flowchart\nnodes:\n  - id: a\n    label: 受付\n  - id: b\n    label: 完了\nedges:\n  - from: a\n    to: b\n```";
const F = ja.slideForm;

let root: Root | null = null;
let slide: SlideIR;
let changes = 0;
beforeAll(async () => { await i18n.changeLanguage("ja"); });
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
});

async function open(body: string) {
  slide = parseMd(`# T\n\n${body}`).slides[0];
  changes = 0;
  function Host() {
    const [s, setS] = useState(slide);
    return <SlideEditor slide={s} layout={undefined} onChange={(next) => { slide = next; changes++; setS(next); }} />;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(<Host />));
}
const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const cell = (r: number, c: number) => $<HTMLTextAreaElement>(`[data-cell="${r},${c}"]`);
const button = (name: string, within: ParentNode = document) => [...within.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === name || b.textContent!.trim() === name || b.textContent!.replace(/^[○□] /, "") === name)!;
const click = (el: HTMLElement) => act(async () => el.click());
const focus = (el: HTMLElement) => act(async () => el.focus());
const shiftPress = (el: HTMLElement) => act(async () => { el.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, shiftKey: true })); });
async function type(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : el instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
const md = () => serializeMd({ slides: [slide] });
/** 書き出した Markdown を読み戻しても、同じ Markdown になり、何も落ちない。 */
function expectRoundTrip() {
  const back = parseMdReport(md());
  expect(back.notices).toEqual([]);
  expect(serializeMd(back.deck)).toBe(md());
}

describe("表の升目", () => {
  it("開いてマスを選ぶだけでは何も変わらない", async () => {
    await open(TABLE);
    await focus(cell(2, 1));
    await shiftPress(cell(3, 2));
    await act(async () => cell(2, 1).blur());
    expect(changes).toBe(0);
    expect(document.querySelectorAll('[data-notation="table"] td')).toHaveLength(12);
  });
  it("マスを直すと、Markdown のその行だけが変わる。打っている途中の末尾の空白は消えない", async () => {
    await open(TABLE);
    const before = md().split("\n");
    await focus(cell(2, 1));
    await type(cell(2, 1), "メールで ");
    expect(cell(2, 1).value).toBe("メールで ");
    expect(slide.table!.rows[2][1]).toBe("メールで");
    await type(cell(2, 1), "メールで 送る");
    expect(md().split("\n").filter((l, i) => l !== before[i])).toEqual(["| PDF | メールで 送る | 読む |"]);
    expectRoundTrip();
  });
  it("行・列を足すと空のマスに移り、赤枠は同じマスを指したまま", async () => {
    await open(TABLE);
    await focus(cell(1, 0));
    await click(button("行: ＋下に"));
    expect(slide.table!.rows[2]).toEqual(["", "", ""]);
    await act(async () => { await new Promise((r) => requestAnimationFrame(r)); });
    expect(document.activeElement).toBe(cell(2, 0));
    expect(md()).toContain("<!-- mark: rect cell=4,1:5,3 -->");
    await click(button("列: ＋左に"));
    expect(slide.table!.rows[0]).toEqual(["", "形式", "場面", "受け手"]);
    expect(md()).toContain("<!-- mark: rect cell=4,2:5,4 -->");
    await click(button("列: 削除"));
    await click(button("行: 削除"));
    expect(md()).toBe(serializeMd(parseMd(`# T\n\n${TABLE}`)));
  });
  it("見出しの行は消せず、残りが無くなる消し方は理由を出す", async () => {
    await open(TABLE);
    await focus(cell(0, 0));
    expect(button("行: 削除").disabled).toBe(true);
    await focus(cell(1, 0));
    await shiftPress(cell(3, 0));
    await click(button("行: 削除"));
    expect($('[role="alert"]').textContent).toBe(F.table.refused.last);
    expect(changes).toBe(0);
  });
  it("結合したマスは結合して見え、解除できる", async () => {
    await open("| 区分 | 上期 | << |\n|---|---|---|\n| 東 | 1 | 2 |\n| ^^ | 3 | 4 |");
    expect(cell(1, 0).closest("td")!.rowSpan).toBe(2);
    expect(cell(0, 1).closest("td")!.colSpan).toBe(2);
    expect(button(F.table.split)).toBeUndefined();
    await focus(cell(1, 0));
    await click(button(F.table.split));
    expect(slide.table!.rows[2]).toEqual(["", "3", "4"]);
    expect(slide.table!.rows[0][2]).toBe("<<");
  });
  it("表が 2 つあるとき、直した方だけが変わる", async () => {
    await open(`${TABLE}\n\n| a | b |\n|---|---|\n| 1 | 2 |`);
    const second = $('[data-notation="table"][data-figure="1"]');
    await type(second.querySelector<HTMLTextAreaElement>('[data-cell="1,0"]')!, "9");
    expect(slide.figures!.map((f) => f.kind === "table" && f.rows[1][0])).toEqual(["PowerPoint", "9"]);
    expectRoundTrip();
  });
});

describe("赤丸・赤枠", () => {
  const marks = () => md().match(/<!-- mark.*-->/g) ?? [];
  it("表: マスを選んで付け、形・言葉を変え、消す", async () => {
    await open(TABLE);
    await focus(cell(1, 2));
    await click(button(F.marks.circle));
    expect(marks()).toEqual(["<!-- mark: rect cell=3,1:4,3 -->", "<!-- mark: circle cell=2,3 -->"]);
    await click(button(F.marks.rect)); // 同じマスなら形が変わる
    const row = $('[data-mark="1"]');
    await type(row.querySelector<HTMLInputElement>("input")!, '6" 画面 ');
    expect(row.querySelector("input")!.value).toBe('6" 画面 ');
    expect(marks()[1]).toBe('<!-- mark: rect cell=2,3 "6\' 画面" -->');
    expectRoundTrip();
    await click(button(F.marks.clear));
    expect(marks()).toEqual(["<!-- mark: rect cell=3,1:4,3 -->"]);
    await click(button(F.marks.delete));
    expect(marks()).toEqual([]);
    expect("marks" in slide.table!).toBe(false);
  });
  it("表: 範囲に付け、別のマスへ移す", async () => {
    await open(TABLE.replace(/\n<!--.*/, ""));
    await focus(cell(1, 0));
    await shiftPress(cell(2, 1));
    await click(button(F.marks.rect));
    expect(marks()).toEqual(["<!-- mark: rect cell=2,1:3,2 -->"]);
    await focus(cell(3, 2));
    await click(button(F.marks.moveHere));
    expect(marks()).toEqual(["<!-- mark: rect cell=4,3 -->"]);
  });
  it("図: 箱の名前から選ぶ", async () => {
    await open(DIAGRAM);
    const pane = $("[data-marks-for]");
    await click(button(F.marks.circle, pane));
    expect(marks()).toEqual(["<!-- mark: circle node=a -->"]);
    const select = $<HTMLSelectElement>(`select[aria-label="${F.marks.node}"]`);
    expect([...select.options].map((o) => o.textContent)).toEqual(["受付", "完了"]);
    await type(select, "b");
    expect(marks()).toEqual(["<!-- mark: circle node=b -->"]);
    expectRoundTrip();
  });
  it("画像: 付けると画像の上に出て、矢印キーと数字で動かせる", async () => {
    await open(`![画面](${PNG})`);
    await click(button(F.marks.rect, $("[data-marks-for]")));
    expect(marks()).toEqual(["<!-- mark: rect 35% 35% 30% 30% -->"]);
    const key = (k: string, shiftKey = false) => act(async () => { $('[data-mark-box="0"]').dispatchEvent(new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true })); });
    await key("ArrowRight");
    await key("ArrowDown", true);
    expect(marks()).toEqual(["<!-- mark: rect 36% 35% 30% 31% -->"]);
    await type($<HTMLInputElement>('[data-mark="0"] input[type="number"]'), "10");
    expect(marks()).toEqual(["<!-- mark: rect 10% 35% 30% 31% -->"]);
    expectRoundTrip();
  });
  it("指す相手が無い印も一覧に出て、消せる", async () => {
    await open('| a |\n|---|\n| 1 |\n<!-- mark: rect cell="無い" -->');
    expect($('[data-notation="marks"]').textContent).toContain(F.marks.missing);
    await click(button(F.marks.delete));
    expect(marks()).toEqual([]);
  });
});

describe("コード", () => {
  it("中身と言語を直せる", async () => {
    await open("```python\nprint(1)\n```");
    await type($<HTMLTextAreaElement>('[data-notation="code"] textarea'), "def f():\n\n  return 2\n<!-- note -->\n---\n");
    await type($<HTMLInputElement>('[data-notation="code"] input'), "TypeScript");
    expect(md()).toContain("```typescript\ndef f():\n\n  return 2\n<!-- note -->\n---\n\n```");
    expectRoundTrip();
  });
  it("コードの終わりになる行と、図になる言語名は、反映せずに理由を出す", async () => {
    await open("```python\nprint(1)\n```");
    const before = md();
    const area = $<HTMLTextAreaElement>('[data-notation="code"] textarea');
    await type(area, "a\n```\nb");
    expect(area.value).toBe("a\n```\nb");
    expect($('[role="alert"]').textContent).toBe(F.code.fence);
    await type(area, "print(1)");
    await type($<HTMLInputElement>('[data-notation="code"] input'), "mermaid");
    expect($('[role="alert"]').textContent).toContain("mermaid");
    expect(md()).toBe(before);
    expect(changes).toBe(0);
  });
});
