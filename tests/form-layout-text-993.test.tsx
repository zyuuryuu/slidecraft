// @vitest-environment jsdom
/** form-layout-text-993.test.tsx — #993: スライドのフォームで ```layout ブロックの文字を直す。 */
import { it, expect, beforeAll, afterEach } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import ja from "../src/i18n/locales/ja.json";
import SlideEditor from "../src/components/SlideEditor";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import type { SlideIR } from "../src/engine/slide-schema";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BLOCK = '```layout\n<div style="display:flex; gap:12px">\n  <div>\n    <h3>速い</h3>\n    <p>一瞬で <strong>終わる</strong></p>\n  </div>\n  <div>\n    <h3>安い</h3>\n    <p>無料</p>\n  </div>\n</div>\n```';
let root: Root | null = null;
let current: SlideIR;
let changes = 0;
beforeAll(async () => { await i18n.changeLanguage("ja"); });
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
  changes = 0;
});
let replace: (s: SlideIR) => void;
async function open(md: string) {
  const first = parseMd(md).slides[0];
  function Host() {
    const [slide, setSlide] = useState(first);
    current = slide;
    replace = setSlide;
    return <SlideEditor slide={slide} layout={undefined} onChange={(s) => { changes++; setSlide(s); }} />;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(<Host />));
  return serializeMd({ slides: [first] });
}
const areas = (figure: number) => [...document.querySelectorAll<HTMLTextAreaElement>(`[data-notation="layoutBlock"][data-figure="${figure}"] textarea`)];
async function type(el: HTMLTextAreaElement, text: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(el, text);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const md = () => serializeMd({ slides: [current] });

it("カードごとに見出しと内容の欄が並び、開くだけでは何も変わらない", async () => {
  const before = await open(`# T\n\n${BLOCK}`);
  expect(areas(0).map((a) => a.value)).toEqual(["速い", "一瞬で ", "終わる", "安い", "無料"]);
  const text = document.querySelector('[data-notation="layoutBlock"]')!.textContent!;
  for (const s of ["カード 1", "カード 2", ja.slideForm.layoutBlock.heading, ja.slideForm.layoutBlock.body]) expect(text).toContain(s);
  expect(changes).toBe(0);
  expect(md()).toBe(before);
});
it("直した文字だけが Markdown で変わる。空にしても欄は消えず、末尾の空白も打てる", async () => {
  const before = await open(`# T\n\n${BLOCK}`);
  const el = areas(0)[3];
  await type(el, "");
  expect(areas(0)[3]).toBe(el);
  await type(el, "お得 ");
  expect(el.value).toBe("お得 ");
  await type(el, "お得 & 早い");
  expect(md()).toBe(before.replace("安い", "お得 &amp; 早い"));
});
it("太字の部分を空にしても欄は消えない", async () => {
  await open(`# T\n\n${BLOCK}`);
  await type(areas(0)[2], "");
  await type(areas(0)[2], "完了");
  expect(areas(0).map((a) => a.value)).toEqual(["速い", "一瞬で ", "完了", "安い", "無料"]);
});
it("フォームの外で変わったら（元に戻す・AI の変更）読み直す", async () => {
  await open(`# T\n\n${BLOCK}`);
  await type(areas(0)[0], "とても速い");
  await act(async () => replace(parseMd(`# T\n\n${BLOCK.replace("速い", "静か")}`).slides[0]));
  expect(areas(0)[0].value).toBe("静か");
});
it("2 つ目のブロックを直しても 1 つ目は変わらない", async () => {
  const before = await open(`# T\n\n${BLOCK}\n\n${BLOCK}`);
  await type(areas(1)[0], "別");
  const at = before.lastIndexOf("速い");
  expect(md()).toBe(before.slice(0, at) + "別" + before.slice(at + 2));
});
it("未対応の CSS があっても文字の欄が出て、直した文字だけが Markdown で変わる", async () => {
  const before = await open(`# T\n\n${BLOCK.replace("display:flex;", "display:flex; box-shadow:0 1px 2px #000; background:#fff;")}`);
  expect(areas(0).map((a) => a.value)).toEqual(["速い", "一瞬で ", "終わる", "安い", "無料"]);
  await type(areas(0)[3], "手ごろ");
  expect(md()).toBe(before.replace("安い", "手ごろ"));
});
it("読めない原文と、直せるものが無いブロックは案内だけ", async () => {
  await open('# T\n\n```layout\n<div><table>x</table><p>a</p></div>\n```\n\n```layout\n<div style="padding:8px"></div>\n```');
  for (const n of [0, 1]) {
    const el = document.querySelector<HTMLElement>(`[data-notation="layoutBlock"][data-figure="${n}"]`)!;
    expect(el.dataset.form).toBe("guide");
    expect(el.querySelector("textarea")).toBeNull();
  }
});
it("#1002 アイコンだけのブロックは、アイコンと色の欄が出る。選ぶとその値だけが変わる", async () => {
  const before = await open('# T\n\n```layout\n<div><icon name="layers"/></div>\n```');
  const block = document.querySelector<HTMLElement>('[data-notation="layoutBlock"]')!;
  expect(block.dataset.form).toBe("edit");
  const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.getAttribute("aria-label")?.startsWith(label))!;
  await act(async () => button("アイコン：重なり").click());
  await act(async () => button("稲妻").click());
  expect(md()).toBe(before.replace("layers", "zap"));
  await act(async () => button("アイコンの色：テンプレートの設定").click());
  await act(async () => button("アクセント 2").click());
  expect(md()).toBe(before.replace('name="layers"', 'name="zap" style="color:var(--accent2)"'));
  expect(changes).toBe(2);
});
it("#1002 カードを足す・動かす・消す・1 行の数を変える。元に戻すと Markdown も元どおり", async () => {
  const GRID = BLOCK.replace("display:flex", "display:grid; grid-template-columns:repeat(2, 1fr)");
  const before = await open(`# T\n\n${GRID}`);
  const heads = () => [...document.querySelectorAll<HTMLTextAreaElement>(`[data-notation="layoutBlock"] textarea[aria-label="${ja.slideForm.layoutBlock.heading}"]`)].map((a) => a.value);
  const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.title === name || b.textContent === name)!;
  const press = (name: string) => act(async () => button(name).click());
  expect(document.querySelector<HTMLButtonElement>('[data-notation="layoutBlock"] button[title^="2 枚未満"]')!.disabled).toBe(true);
  await press("＋ カードを追加");
  expect(heads()).toEqual(["速い", "安い", "見出し"]);
  await type(areas(0)[5], "新しい");
  await press("カード 3を前へ移動");
  expect(heads()).toEqual(["速い", "新しい", "安い"]);
  const select = [...document.querySelectorAll<HTMLSelectElement>('[data-notation="layoutBlock"] select')].pop()!;
  expect(select.value).toBe("3");
  await press("カード 2を削除");
  expect(md()).toBe(before);
  await act(async () => { select.value = "1"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(md()).toBe(before.replace("repeat(2, 1fr)", "repeat(1, 1fr)"));
});

const inBlock = (yaml: string) => `# 題\n\n\`\`\`layout\n<div style="display:flex">\n  <p>売上</p>\n  <diagram style="flex:1">\n${yaml.replace(/^/gm, "    ")}\n  </diagram>\n</div>\n\`\`\`\n`;

it("#1068: the numbers of a chart inside the block are edited in the form; only they change", async () => {
  await open(inBlock("type: xychart\nnodes: []\nxychart:\n  labels: true  # 値\n  categories: [Q1, Q2]\n  series:\n    - {kind: bar, name: 売上, values: [1, 1]}"));
  const before = md();
  const cell = (r: number, c: number) => document.querySelector<HTMLTextAreaElement>(`[data-notation="layoutBlock"] [data-cell="${r},${c}"]`)!;
  await type(cell(2, 1), "7");
  expect(md()).toBe(before.replace("[1, 1]", "[1, 7]"));
  await type(cell(1, 0), "</diagram>"); // would end the block's figure early: refused
  expect(md()).toBe(before.replace("[1, 1]", "[1, 7]"));
});

it("#1068: the box names of a diagram inside the block; a block with nothing but a figure too", async () => {
  await open("# 題\n\n```layout\n<diagram>\ntype: flowchart\nnodes:\n  - {id: a, label: 受付}\n</diagram>\n```\n");
  await type([...document.querySelectorAll<HTMLTextAreaElement>('[data-notation="layoutBlock"] textarea')][0], "窓口");
  expect(md()).toContain("label: 窓口");
});

it("#1069: a figure without numbers or boxes is listed, and the block's texts stay editable", async () => {
  await open(inBlock("type: timeline\nnodes: []\ntimeline:\n  sections:\n    - {name: 4月, items: [開始]}"));
  const block = document.querySelector('[data-notation="layoutBlock"]')!;
  expect(block.getAttribute("data-form")).toBe("edit");
  expect(block.querySelectorAll("textarea")).toHaveLength(1);
  expect(block.textContent).toContain("timeline");
  expect(block.textContent).toContain(ja.slideForm.layoutBlock.diagram);
});
