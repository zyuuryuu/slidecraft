// @vitest-environment jsdom
/**
 * column-width-form.test.tsx — フォームの「列の幅」（ADR-0056）。列ごとに % を打つと、原稿のその列の行に幅が付く。
 */
import { describe, it, expect, beforeAll, afterEach } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync, readdirSync } from "fs";
import { resolve } from "path";
import i18n from "../src/i18n";
import ja from "../src/i18n/locales/ja.json";
import SettingsSection from "../src/components/slide-form/SettingsSection";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import { loadTemplate } from "../src/engine/template-loader";
import { buildCatalog } from "../src/engine/template-catalog";
import type { SlideIR } from "../src/engine/slide-schema";
import type { SlideContext } from "../src/engine/slide-settings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const S = ja.slideForm.settings;
const DIR = resolve(__dirname, "../public/templates/slide");

let root: Root | null = null;
let latest: SlideIR;
beforeAll(async () => { await i18n.changeLanguage("ja"); });
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  document.body.innerHTML = "";
});
async function open(md: string, context?: SlideContext) {
  function Host() {
    const [slide, setSlide] = useState(parseMd(md).slides[0]);
    latest = slide;
    return <SettingsSection slide={slide} layout={undefined} context={context} onChange={setSlide} />;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(<Host />));
  const heading = document.querySelector<HTMLButtonElement>('[data-section="settings"] > button')!;
  if (heading.getAttribute("aria-expanded") !== "true") await act(async () => heading.click());
}
const contextOf = async (part: string): Promise<SlideContext> => {
  const t = await loadTemplate(new Uint8Array(readFileSync(resolve(DIR, readdirSync(DIR).find((f) => f.includes(part))!))));
  return { slideIndex: 1, totalSlides: 3, catalog: buildCatalog(t), layouts: t.layouts };
};
const group = () => document.querySelector<HTMLElement>('[data-notation="columnWidths"]');
const inputs = () => [...group()!.querySelectorAll("input")];
const type = (n: number, text: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(inputs()[n], text);
  inputs()[n].dispatchEvent(new Event("input", { bubbles: true }));
});
const md = () => serializeMd({ slides: [latest] });
const TWO = "# T\n\n<!-- col -->\n- 左\n\n<!-- col -->\n- 右";

describe("列の幅", () => {
  it("列ごとに欄があり、空欄は「自動」。打つとその列に幅が付き、残りの列は受け取る割合を示す", async () => {
    await open(TWO);
    expect(inputs().map((i) => i.placeholder)).toEqual([S.widthAuto, S.widthAuto]);
    await type(0, "4"); // 打ちかけ
    expect(md()).not.toContain("width");
    expect(group()!.textContent).toContain("10〜90");
    await type(0, "40");
    expect(md()).toContain("<!-- col width=40% -->\n- 左\n\n<!-- col -->\n- 右");
    expect(inputs()[1].placeholder).toBe("60");
    await type(0, "");
    expect(md().trim()).toBe(TWO);
  });

  it("列に分かれていないスライドと、カードのスライドには出さない", async () => {
    await open("# T\n\n- 本文");
    expect(group()).toBeNull();
    await act(async () => root!.unmount());
    await open("# T\n\n<!-- card -->\n### A\n- 1\n\n<!-- card -->\n### B\n- 2");
    expect(group()).toBeNull();
  });

  it("動かせないレイアウトでは入力できず理由を出す。書いてある幅は消せる", async () => {
    const context = await contextOf("Executive");
    const pin = "<!-- slide: Column.2Body.Equal -->\n";
    await open(pin + TWO, context);
    expect(inputs().every((i) => i.disabled)).toBe(true);
    expect(group()!.textContent).toContain(S.widthBlocked.decorated);
    await act(async () => root!.unmount());
    await open(pin + TWO.replace("col", "col width=40%"), context);
    expect(inputs().map((i) => i.disabled)).toEqual([false, true]);
    await type(0, "");
    expect(md()).not.toContain("width");
  });
});
