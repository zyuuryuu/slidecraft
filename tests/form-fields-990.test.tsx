// @vitest-environment jsdom
/**
 * form-fields-990.test.tsx — #990: フォームの欄が普段の言葉で、項目ごとに出る。App と同じく、直すたびに
 * 新しいスライドを渡し直して、書き出した Markdown のどこが変わったかを見る。
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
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

async function open(md: string, layoutName?: string) {
  const catalog = buildCatalog(tpl);
  current = parseMd(md).slides[0];
  changes = 0;
  function Host() {
    const [slide, setSlide] = useState(current);
    const layout = findSlideLayout(tpl, slide, layoutName ?? autoSelectLayout(slide, 1, 3, catalog));
    return <SlideEditor slide={slide} layout={layout} onChange={(s) => { current = s; changes++; setSlide(s); }} />;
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
    el.setSelectionRange(value.length, value.length);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const click = (text: string) => act(async () => [...document.querySelectorAll("button")].find((b) => b.textContent === text || b.title === text)!.click());

const KPI = "# 数字で見る\n\n<!-- kpi -->\n### 売上\n120 億円\n前年比 +12%\n\n<!-- kpi -->\n### 利益\n40 億円\n過去最高\n\n<!-- kpi -->\n### 件数\n3 件\n新規\n";
const STEP = "# 手順\n\n<!-- step -->\n### 選ぶ\n- 内蔵\n- 会社\n\n<!-- step * -->\n### 頼む\n- 原稿\n\n<!-- step -->\n### 配る\n- 書き出す\n";

describe("KPI・手順・比較の欄", () => {
  it("KPI は名前・値・補足。値だけを直すと、その 1 行だけが変わる", async () => {
    await open(KPI);
    expect(labels()).toEqual(["題名", ...["数字 1", "数字 2", "数字 3"].flatMap((n) => [`${n} 名前`, `${n} 値`, `${n} 補足`])]);
    await type("数字 2 値", "45 億円");
    expect(md()).toBe(KPI.replace("40 億円", "45 億円"));
  });
  it("値を消して打ち直しても、補足はそのまま", async () => {
    await open(KPI);
    await type("数字 1 値", "");
    expect(input("数字 1 補足").value).toBe("前年比 +12%");
    await type("数字 1 値", "9");
    expect(md()).toBe(KPI.replace("120 億円", "9"));
  });
  it("手順の内容は「• 」つきで出て、改行で 1 項目増える。打ちかけの空の行は原稿に入らない", async () => {
    await open(STEP);
    expect(input("手順 1 内容").value).toBe("• 内蔵\n• 会社");
    await type("手順 1 内容", "• 内蔵\n• 会社\n");
    expect(input("手順 1 内容").value).toBe("• 内蔵\n• 会社\n• ");
    expect(changes).toBe(0);
    await type("手順 1 内容", "• 内蔵\n• 会社\n• 自作");
    expect(md()).toBe(STEP.replace("- 会社", "- 会社\n- 自作"));
  });
  it("足す・並べ替え・消す・現在地", async () => {
    await open(STEP);
    await click("手順 2を前へ移動");
    expect(input("手順 1 見出し").value).toBe("頼む");
    expect(input("手順 1 内容").value).toBe("• 原稿");
    await click("＋ 手順を追加");
    await type("手順 4 見出し", "見直す");
    await type("手順 4 内容", "読む");
    expect(md()).toContain("<!-- step -->\n### 見直す\n- 読む");
    await click("手順 4を削除");
    await click("手順 1を後ろへ移動");
    expect(md()).toBe(STEP);
    await act(async () => document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[1].click());
    expect(md()).toBe(STEP.replace("step *", "step"));
  });
  it("比較は左と右。入れ替えられる", async () => {
    const C = "# 比較\n\n<!-- compare -->\n### 内製\n- 安い\n\n<!-- compare -->\n### 外注\n- 早い\n";
    await open(C);
    expect(labels()).toEqual(["題名", "左 見出し", "左 内容", "右 見出し", "右 内容"]);
    await click("⇄ 左右を入れ替え");
    expect(md()).toBe("# 比較\n\n<!-- compare -->\n### 外注\n- 早い\n\n<!-- compare -->\n### 内製\n- 安い\n");
  });
  it("項目の形に合わないものは、原文の 1 つの欄で出る", async () => {
    await open("# T\n\n<!-- card -->\n### A\n- 1\n### B\n- 2\n\n<!-- card -->\n### C\n- 3\n");
    expect(input("カード 1").value).toBe("### A\n- 1\n### B\n- 2");
    expect(input("カード 2 見出し").value).toBe("C");
  });
});

describe("欄の名前と並び", () => {
  it("題名が先頭。内部名と番号は、マウスを乗せたときだけ", async () => {
    await open("# T\n\n- 本文\n\nTakeaway: 結論\nSource: 出典元");
    expect(labels()).toEqual(["題名", "本文", "結論", "出典"]);
    expect(document.body.textContent).not.toMatch(/idx|\w+\.\w+/);
    expect(document.querySelector('[data-idx="15"] [title]')!.getAttribute("title")).toMatch(/\(idx \d+\)/);
  });
  it("右上のラベルと章一覧は、書き方を欄の中の薄い字で示す", async () => {
    await open("# T\n\n- 本文\n\nSticker: 試案\nTracker: on");
    expect(labels()).toEqual(["題名", "本文", "右上のラベル", "右上の章一覧"]);
    expect(input("右上のラベル").placeholder).toBe("例: 試案");
    expect(input("右上の章一覧").placeholder).toBe("on で開始、off で終了");
    expect(input("本文").placeholder).toBe("行頭の「・」や「1.」は箇条書きになります。");
  });
  it("置き場に入らない長い結論は、直せて、スライドに出ないことが分かる", async () => {
    await open(`${KPI.replace(/^(# .*)$/m, "$1\n> 副題")}\nTakeaway: 好調`); // 副題が無ければ、結論は題名の下に出る。短ければ数値の外に出る（#1266）
    expect(document.querySelector('[data-idx="callout"]')!.textContent).not.toContain("スライドに表示されません");
    const long = "とても長い結論".repeat(60);
    await type("結論", long);
    expect(md()).toContain(`Takeaway: ${long}`);
    expect(document.querySelector('[data-idx="callout"]')!.textContent).toContain("スライドに表示されません");
    expect(document.querySelector('[data-idx="1"]')!.textContent).not.toContain("スライドに表示されません");
  });
  it("空の欄は畳まれ、押すと開き、消しても閉じない", async () => {
    await open("# T\n\n- 本文");
    expect(labels()).not.toContain("出典");
    await click("＋ 出典");
    await type("出典", "総務省");
    expect(md()).toBe("# T\n\n- 本文\n\nSource: 総務省\n");
    await type("出典", "");
    expect(labels()).toContain("出典");
    expect(md()).toBe("# T\n\n- 本文\n");
  });
});

describe("空の本文の枠", () => {
  const CLOSING = "Closing.1Steps.Single+1Notes";
  let midnight: TemplateData;
  beforeAll(async () => {
    midnight = tpl;
    tpl = await loadTemplate(readFileSync(resolve(__dirname, "fixtures/templates/技術報告_スタンダード水色_全レイアウト見本.pptx")));
  });
  afterAll(() => { tpl = midnight; });
  const bodies = () => labels().filter((l) => l?.startsWith("本文"));
  it("中身のある本文だけを出し、空の枠は「追加できる項目」に畳む", async () => {
    await open("# 次のステップ\n\n- 申し込む\n- 試す", CLOSING);
    expect(bodies()).toEqual(["本文 1"]);
    expect(input("本文 1").value).toContain("申し込む");
    await click("＋ 本文 2");
    expect(bodies()).toHaveLength(2);
    expect(document.querySelectorAll('textarea[aria-label^="本文"]')).toHaveLength(2);
  });
  it("何も書いていないスライドでは全部の枠を出し、片方に打っても、もう片方は消えない", async () => {
    await open("# 次のステップ", CLOSING);
    expect(bodies()).toEqual(["本文 1", "本文 2"]);
    await type("本文 1", "申し込む");
    expect(bodies()).toEqual(["本文 1", "本文 2"]);
  });
});

describe("図の欄", () => {
  const D = "# 流れ\n\n```diagram\ntype: flowchart # 横\nnodes:\n  - {id: a, label: 受付}\n  - {id: b, label: 完了}\nedges:\n  - {from: a, to: b, label: 渡す}\n```\n";
  it("箱の名前と矢印の文字を直すと、その文字だけが変わる。元の記述は畳んである", async () => {
    await open(D);
    expect(labels()).toEqual(["題名", "箱 1 の名前", "箱 1 の補足", "箱 2 の名前", "箱 2 の補足", "受付 → 完了"]);
    await type("箱 1 の名前", "窓口");
    await type("窓口 → 完了", "送る");
    expect(md()).toBe(D.replace("受付", "窓口").replace("渡す", "送る"));
  });
  it("図だけのスライドにも結論を足せて、スライドに出る（#973 の帯）", async () => {
    await open(D);
    await click("＋ 結論");
    await type("結論", "窓口は 1 つ");
    expect(md()).toContain("Takeaway: 窓口は 1 つ");
    expect(document.querySelector('[data-idx="callout"]')!.textContent).not.toContain("スライドに表示されません");
  });
  it("箱も数字の欄も無い図は、元の記述を開いて出す", async () => { // グラフと数字カードは #1068 で升目の欄になった
    await open("# T\n\n```diagram\ntype: timeline\nnodes: []\ntimeline:\n  sections:\n    - {name: 4月, items: [開始]}\n```\n");
    expect([...document.querySelectorAll("textarea")].some((a) => a.value.includes("type: timeline"))).toBe(true);
  });
});
