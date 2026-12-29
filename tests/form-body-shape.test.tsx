// @vitest-environment jsdom
/** form-body-shape.test.tsx — 印の無い本文が、フォームで形に合う欄に分かれて出る（body-form を画面から）。 */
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

describe("印の無い本文", () => {
  it("「名前：内容」の行は、名前と内容の欄。直した 1 行だけが変わる", async () => {
    await open(PAIRS);
    expect(labels()).toEqual(["題名", "項目 1 名前", "項目 1 内容", "項目 2 名前", "項目 2 内容"]);
    expect(changes).toBe(0);
    await type("項目 2 内容", "確認する一覧");
    expect(md()).toBe(PAIRS.replace("一覧", "確認する一覧"));
  });
  it("消して打ち直す・「：」を打つ間も、欄は入れ替わらない", async () => {
    await open(PAIRS);
    for (const v of ["", "田", "田中：代理"]) {
      await type("項目 1 名前", v);
      expect(input("項目 1 名前").value).toBe(v);
      expect(labels()).toHaveLength(5);
    }
    await type("項目 1 名前", "田中");
    expect(md()).toBe(PAIRS);
  });
  it("足す・並べ替え・消す。書きかけの空の項目は原稿に入らない", async () => {
    await open(PAIRS);
    await click("＋ 項目を足す");
    expect(md()).toBe(PAIRS);
    await type("項目 3 名前", "鈴木");
    await type("項目 3 内容", "集計");
    expect(md()).toBe(`${PAIRS}- 鈴木：集計\n`);
    await click("項目 3を前へ移動");
    await click("項目 1を削除");
    expect(md()).toBe("# 宿題\n\n- 鈴木：集計\n- 佐藤：一覧\n");
  });
  it("「1 つの欄で編集」で元の欄に戻り、もう一度分けられる", async () => {
    await open(PAIRS);
    await click("1 つの欄で編集");
    expect(input("本文").value).toBe("- 田中：日程案\n- 佐藤：一覧");
    await type("本文", "- 田中：日程案\n- 佐藤：一覧\n- 鈴木：集計");
    expect(labels()).toEqual(["題名", "本文"]);
    await click("項目ごとに編集");
    expect(input("項目 3 名前").value).toBe("鈴木");
  });
  it("空のスライドに打っている間は 1 つの欄のまま", async () => {
    await open("# T\n\n- 本文\n");
    await type("本文", "- 田中：日程案\n- 佐藤：一覧");
    expect(labels()).toEqual(["題名", "本文"]);
    expect(document.body.textContent).toContain("項目ごとに編集");
  });
  it("見出しの繰り返しは項目、共通の行名は欄の名前になる。区切りのあるカードでも同じ", async () => {
    const items = ["### 要件\n- 担当：田中\n- 期限：7月", "### 設計\n- 担当：佐藤\n- 期限：8月"];
    const free = `# 計画\n\n${items.join("\n\n")}\n`;
    await open(free);
    expect(labels()).toEqual(["題名", ...["項目 1", "項目 2"].flatMap((n) => [`${n} 見出し`, `${n} 担当`, `${n} 期限`])]);
    await type("項目 2 期限", "9月");
    expect(md()).toBe(free.replace("8月", "9月"));
    await act(async () => root!.unmount());
    document.body.innerHTML = "";
    const declared = `# 計画\n\n${items.map((i) => `<!-- card -->\n${i}`).join("\n\n")}\n`;
    await open(declared);
    await type("カード 1 担当", "");
    await type("カード 1 担当", "山本");
    expect(md()).toBe(declared.replace("田中", "山本"));
    await click("1 つの欄で編集");
    expect(input("カード 1 内容").value).toBe("• 担当：山本\n• 期限：7月");
  });
  it("種類の違う節は、見出しと中身の欄が順に並ぶ", async () => {
    const src = "# 議事録\n\n### 決定\n- 定例は水曜\n\n### 宿題\n- 田中：日程案\n- 佐藤：一覧\n";
    await open(src);
    expect(labels()).toEqual(["題名", "本文 見出し 1", "本文 文章", "本文 見出し 2", "項目 1 名前", "項目 1 内容", "項目 2 名前", "項目 2 内容"]);
    await type("本文 見出し 1", "決まったこと");
    await type("本文 文章", "• 定例は木曜");
    expect(md()).toBe(src.replace("決定", "決まったこと").replace("水曜", "木曜"));
  });
  it("チェックの切り替え", async () => {
    await open("# 準備\n\n- [x] 会場\n- [ ] 資料\n");
    await act(async () => (input("やること 2 済み") as HTMLInputElement).click());
    expect(md()).toBe("# 準備\n\n- [x] 会場\n- [x] 資料\n");
  });
  it("ほかで直されたら（取り消し・AI）、その中身で出し直す", async () => {
    await open(PAIRS);
    await act(async () => replace(parseMd("# 宿題\n\n1. 集める\n2. 選ぶ\n").slides[0]));
    expect(labels()).toEqual(["題名", "手順 1", "手順 2"]);
    await act(async () => replace(parseMd("# 宿題\n\n文だけ\n").slides[0]));
    expect(input("本文").value).toBe("文だけ");
  });
});
