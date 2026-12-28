// @vitest-environment jsdom
/** form-svg-parts.test.tsx — スライドのフォームで、```layout の図の文字と部品（色・線・矢印・位置）を直す（ADR-0044 D5）。 */
import { it, expect, beforeAll, afterEach } from "vitest";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import i18n from "../src/i18n";
import ja from "../src/i18n/locales/ja.json";
import SlideEditor from "../src/components/SlideEditor";
import { partControls } from "../src/engine/layout-block-svg-edit";
import { parseMd } from "../src/engine/md-parser";
import { serializeMd } from "../src/engine/md-serializer";
import type { SlideIR } from "../src/engine/slide-schema";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const MD = '# T\n\n```layout\n<svg viewBox="0 0 100 50">\n  <line x1="0" y1="9" x2="50" y2="9" stroke="var(--accent1)" stroke-width="2"/>\n  <circle cx="20" cy="20" r="9"/>\n  <text x="20" y="20" font-size="6">計画<tspan x="20" dy="8">1 周</tspan></text>\n</svg>\n```';
let root: Root | null = null;
let current: SlideIR;
let changes = 0;
beforeAll(async () => { await i18n.changeLanguage("ja"); });
afterEach(async () => { if (root) await act(async () => root!.unmount()); root = null; document.body.innerHTML = ""; changes = 0; });
async function open() {
  const first = parseMd(MD).slides[0];
  function Host() {
    const [slide, setSlide] = useState(first);
    current = slide;
    return <SlideEditor slide={slide} layout={undefined} onChange={(s) => { changes++; setSlide(s); }} />;
  }
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root!.render(<Host />));
  return serializeMd({ slides: [first] });
}
const md = () => serializeMd({ slides: [current] });
const L = ja.slideForm.svgParts;
const part = (name: string) => [...document.querySelectorAll<HTMLElement>("[data-svg-parts] details")].find((d) => d.querySelector("summary")!.textContent === name)!;
const control = <E extends HTMLElement>(p: HTMLElement, label: string) => [...p.querySelectorAll("label")].find((l) => l.textContent!.startsWith(label))!.querySelector<E>("input, select")!;

it("開くだけでは何も変わらず、図の文字が 1 行ごとの欄になる", async () => {
  const before = await open();
  expect([...document.querySelectorAll<HTMLTextAreaElement>('[data-notation="layoutBlock"] textarea')].map((a) => a.value)).toEqual(["計画", "1 周"]);
  expect(changes).toBe(0);
  expect(md()).toBe(before);
});
it("線に矢印を付け、位置を直す。直した値だけが変わる", async () => {
  const before = await open();
  const arrow = control<HTMLSelectElement>(part("線 1"), L.attr["marker-end"]);
  await act(async () => { arrow.value = "arrow"; arrow.dispatchEvent(new Event("change", { bubbles: true })); });
  const withArrow = before.replace('stroke-width="2"/>', 'stroke-width="2" marker-end="arrow"/>');
  expect(md()).toBe(withArrow);
  const r = control<HTMLInputElement>(part("円 1"), L.attr.r);
  const leave = async (v: string) => act(async () => { r.focus(); r.value = v; r.blur(); });
  await leave("abc"); // 読めない値は入れず、元に戻す
  expect(r.value).toBe("9");
  expect(md()).toBe(withArrow);
  await leave("12");
  expect(md()).toBe(withArrow.replace('r="9"', 'r="12"'));
});
it("どの要素のどの項目にも名前がある", () => {
  for (const tag of Object.keys(L.tag)) {
    const c = partControls({ tag, attrs: { opacity: "", "stroke-opacity": "", "dominant-baseline": "" } });
    for (const a of [...c.color, ...c.style, ...c.place]) expect(L.attr, `${tag} ${a}`).toHaveProperty([a]);
  }
});
