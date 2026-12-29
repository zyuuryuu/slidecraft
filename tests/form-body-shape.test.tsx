// @vitest-environment jsdom
/** form-body-shape.test.tsx — 本文は 1 つの欄。手で書いた文字を読み取り（typed-lines）、打った文字は書き換えない。 */
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import SlideEditor from "../src/components/SlideEditor";
import { loadTemplate, autoSelectLayout, type TemplateData } from "../src/engine/template-loader";
import { findSlideLayout } from "../src/engine/body-arrange-layout";
import { buildCatalog } from "../src/engine/template-catalog";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import type { SlideIR } from "../src/engine/slide-schema";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let tpl: TemplateData;
let root: Root | null = null;
let current: SlideIR;
let replace: (s: SlideIR) => void;
let changes = 0;
beforeAll(async () => {
  await i18n.changeLanguage("ja");
  tpl = await loadTemplate(readFileSync(resolve(__dirname, "fixtures/templates/Midnight_Executive_30_TemplateOnly.pptx")));
});
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
});

async function open(md: string) {
  const catalog = buildCatalog(tpl);
  current = parseMd(md).slides[0];
  changes = 0;
  function Host() {
    const [slide, setSlide] = useState(current);
    replace = (s) => { current = s; setSlide(s); };
    return <SlideEditor slide={slide} layout={findSlideLayout(tpl, slide, autoSelectLayout(slide, 1, 3, catalog))} onChange={(s) => { changes++; replace(s); }} />;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(<Host />));
}
const md = () => serializeMd({ slides: [current] });
const input = (label: string) => document.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[aria-label="${label}"]`)!;
const labels = () => [...document.querySelectorAll("input[aria-label], textarea[aria-label]")].map((e) => e.getAttribute("aria-label"));
async function type(label: string, value: string) {
  const el = input(label);
  const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const click = (text: string) => act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === text || b.title === text)!.click());

const PAIRS = "# 宿題\n\n- 田中：日程案\n- 佐藤：一覧\n";
const paste = (label: string, text: string) => act(async () => {
  const e = new Event("paste", { bubbles: true, cancelable: true });
  Object.assign(e, { clipboardData: { getData: () => text } });
  input(label).dispatchEvent(e);
});

describe("本文は 1 つの欄", () => {
  it.each([
    ["箇条書き", "# T\n\n- 甲\n- 乙\n"], ["名前：内容", PAIRS], ["番号", "# T\n\n1. 集める\n  - 名簿\n2. 選ぶ\n"],
    ["見出し", "# T\n\n### 決定\n- 水曜\n\n### 宿題\n- 田中：日程案\n- 佐藤：一覧\n"], ["チェック", "# T\n\n- [x] 会場\n- [ ] 資料\n"],
  ])("%s: 欄に分かれず、開いただけでは原稿は変わらない", async (_, src) => {
    await open(src);
    expect(labels()).toEqual(["題名", "本文"]);
    expect(input("本文").value).toBe(src.slice(src.indexOf("\n\n") + 2, -1));
    expect(changes).toBe(0);
    expect(md()).toBe(src);
  });
  it("打った文字はそのまま残り、原稿には決まった書き方で入る", async () => {
    await open(PAIRS);
    for (const [typed, stored] of [
      ["・", "・"], ["・売上", "- 売上"], ["・売上\n", "- 売上"], ["・売上\n　・国内", "- 売上\n  - 国内"], ["①集める\n②選ぶ", "1. 集める\n2. 選ぶ"],
      ["3. 三番目から", "1. 三番目から"], ["", ""], ["\n", ""], ["1）集める", "1. 集める"],
    ]) {
      await type("本文", typed);
      expect(input("本文").value).toBe(typed);
      expect(md().trimEnd()).toBe(`# 宿題${stored && `\n\n${stored}`}`);
    }
  });
  it("全部消しても本文の欄は残り、続けて打てる（本文の無いレイアウトに変わっても）", async () => {
    await open(PAIRS);
    const box = input("本文");
    await type("本文", "");
    expect(input("本文")).toBe(box);
    await type("本文", "・新しく");
    expect(input("本文")).toBe(box);
    expect(md()).toBe("# 宿題\n\n- 新しく\n");
  });
  it("ほかで直されたら（取り消し・AI）、その中身で出し直す", async () => {
    await open(PAIRS);
    await type("本文", "・売上");
    await act(async () => replace(parseMd("# 宿題\n\n- 利益\n").slides[0]));
    expect(input("本文").value).toBe("- 利益");
  });
  it("Excel のマスを貼ると、本文はそのままで表が入る", async () => {
    await open(PAIRS);
    await paste("本文", "月\t売上\r\n4月\t120\r\n");
    // 本文の下に表を書いた原稿を読んだときと同じスライドになる
    expect(md()).toBe(serializeMd(parseMd(`${PAIRS}\n| 月 | 売上 |\n| --- | --- |\n| 4月 | 120 |\n`)));
    expect(parseMd(md()).slides[0].table).toEqual(current.table);
    expect(labels()).toContain("本文");
    const before = changes;
    await paste("本文", "売上\n利益");
    expect(changes).toBe(before); // ふつうの文字はブラウザの貼り付けに任せる
  });
  it("2 列のページの右の本文に貼った表は、読み直しても右の列にある", async () => {
    await open("# T\n\n<!-- col -->\n- 左\n\n<!-- col -->\n- 右\n");
    await paste("本文 2", "月\t売上\n4月\t120");
    expect(parseMd(md()).slides[0].table).toEqual(current.table);
  });
});

describe("カードの担当・期限の欄（変更なし）", () => {
  it("共通の行名は欄の名前になり、1 つの欄にもできる", async () => {
    const declared = "# 計画\n\n<!-- card -->\n### 要件\n- 担当：田中\n- 期限：7月\n\n<!-- card -->\n### 設計\n- 担当：佐藤\n- 期限：8月\n";
    await open(declared);
    await type("カード 1 担当", "");
    await type("カード 1 担当", "山本");
    expect(md()).toBe(declared.replace("田中", "山本"));
    await click("1 つの欄で編集");
    expect(input("カード 1 内容").value).toBe("• 担当：山本\n• 期限：7月");
  });
});
