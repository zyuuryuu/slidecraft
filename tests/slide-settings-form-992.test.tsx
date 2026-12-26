// @vitest-environment jsdom
/**
 * slide-settings-form-992.test.tsx — #992: フォームの「スライドの設定」。押す・打つと、その設定の付いたスライドが
 * 渡る。使っていなければ畳み、使っていれば開く。効かない選択肢は理由を出して押せない。
 */
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import ja from "../src/i18n/locales/ja.json";
import SettingsSection from "../src/components/slide-form/SettingsSection";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import type { SlideIR } from "../src/engine/slide-schema";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const S = ja.slideForm.settings;
const TABLE = "| 項目 | 値 |\n|---|---|\n| 売上 | 120 |";

let root: Root | null = null;
let latest: SlideIR;
let replace: (s: SlideIR) => void;
let changes = 0;
beforeAll(async () => { await i18n.changeLanguage("ja"); });
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
});
async function open(md: string) {
  changes = 0;
  function Host() {
    const [slide, setSlide] = useState(parseMd(md).slides[0]);
    latest = slide;
    replace = setSlide;
    return <SettingsSection slide={slide} layout={undefined} onChange={(s) => { changes++; setSlide(s); }} />;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(<Host />));
}
const md = () => serializeMd({ slides: [latest] });
const heading = () => document.querySelector<HTMLButtonElement>('[data-section="settings"] > button')!;
const isOpen = () => heading().getAttribute("aria-expanded") === "true";
const button = (label: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === label)!;
const click = (el: HTMLElement) => act(async () => el.click());
const area = () => document.querySelector("textarea")!;
const type = (text: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area(), text);
  area().dispatchEvent(new Event("input", { bubbles: true }));
});

describe("#992 スライドの設定", () => {
  it("使っていなければ畳み、開け閉めしてもスライドは変わらない", async () => {
    await open("# T\n\n- 本文");
    expect(isOpen()).toBe(false);
    expect(document.querySelector("textarea")).toBeNull();
    await click(heading());
    expect(isOpen()).toBe(true);
    await click(button(S.arrangeValue.side)); // すでに選ばれているもの
    await click(button(S.styleValue.normal));
    await click(heading());
    expect(changes).toBe(0);
  });
  it.each(["<!-- arrange: stack -->\n# T\n\n- 本文\n\n" + TABLE, "<!-- section -->\n# T", "<!-- quote -->\n# T\n\n引用", "# T\n\n- 本文\n\n<!-- note -->\nメモ"])("使っていれば開く: %s", async (src) => {
    await open(src);
    expect(isOpen()).toBe(true);
  });
  it("後から設定が付いたら開く（AI の変更・元に戻す）", async () => {
    await open("# T\n\n- 本文");
    await act(async () => replace(parseMd("# T\n\n- 本文\n\n<!-- note -->\nメモ").slides[0]));
    expect(isOpen()).toBe(true);
    expect(area().value).toBe("メモ");
  });
  it("並べ方・章・見せ方を押すと Markdown に付く", async () => {
    await open(`# T\n\n- 本文\n\n${TABLE}`);
    await click(heading());
    await click(button(S.arrangeValue.fill));
    expect(md()).toContain("<!-- arrange: fill -->");
    expect(button(S.arrangeValue.fill).getAttribute("aria-pressed")).toBe("true");
    await click(document.querySelector<HTMLElement>('[data-notation="section"] input')!);
    expect(md()).toContain("<!-- section -->");
    expect(button(S.styleValue.statement).disabled).toBe(true); // 表の入る場所が無くなるので選べない
    await click(button(S.arrangeValue.side));
    expect(md()).not.toContain("arrange");
  });
  it("大きな 1 文を押すと Markdown に付く", async () => {
    await open("# T\n\n大きな 1 文です");
    await click(heading());
    await click(button(S.styleValue.statement));
    expect(md()).toContain("<!-- statement -->");
  });
  it("ノートを打つ・全部消しても欄は残り、書き直せる", async () => {
    await open("# T\n\n- 本文\n\n<!-- note -->\nメモ");
    await type("");
    expect(md()).not.toContain("<!-- note -->");
    expect(isOpen()).toBe(true);
    await type("新しいメモ\n---\n<!-- section -->");
    expect(area().value).toBe("新しいメモ\n---\n<!-- section -->");
    const again = parseMd(md()).slides;
    expect(again.length).toBe(1);
    expect(again[0].sectionBreak).toBeUndefined();
  });
  it("効かない選択肢は押せず、理由が画面に出る。戻すほうは押せる", async () => {
    await open("<!-- arrange: stack -->\n# T\n\n- 本文");
    expect(button(S.arrangeValue.fill).disabled).toBe(true);
    expect(button(S.arrangeValue.side).disabled).toBe(false);
    expect(document.body.textContent).toContain(S.arrangeBlocked.noFigure);
    await click(button(S.arrangeValue.side));
    expect(latest.arrange).toBeUndefined();
  });
  it("目次のスライドには設定を出さない（書き出しに残らないため）", async () => {
    await open("<!-- toc -->");
    expect(document.querySelector('[data-section="settings"]')).toBeNull();
    expect(document.querySelector('[data-notation="toc"]')).not.toBeNull();
  });
});
